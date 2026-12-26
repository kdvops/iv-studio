"""IV H3 Cast: several characters in one MiniMax H3 shot, each one's LoRA kept to their own body, words and voice.

H3 runs one row of tokens per step: text, sound, picture. A linear layer treats every token on its own and a LoRA only
adds to a linear layer's output, so each LoRA's addition is worked out for, and added to, only the picture tokens
inside its person's box, the words that are about them and the part of the clip they speak in.

The idea and the stand-in layer are adapted from Cast Canvas in ComfyUI-AusBoss (MIT, Copyright (c) 2026 ausboss; the
licence is in LICENSE-AusBoss beside this file).
"""
import bisect
import json
import os
import re

import torch

import comfy.ops
import comfy.patcher_extension
import comfy.utils
import folder_paths

KEY = "iv_h3_cast"
ROWS_AT_ONCE = 4096  # tokens per LoRA step, to keep the extra memory small
_NAME = re.compile(r"^(?:lora_unet_|diffusion_model\.)blocks[._](\d+)[._](attn|mlp)[._](qkv_proj|out_proj|fc1|fc2)\.(.+)$")
_PART = {"lora_down.weight": "down", "lora_A.weight": "down", "lora_up.weight": "up", "lora_B.weight": "up", "alpha": "alpha"}


def read_lora(state):
    """{'blocks.0.attn.qkv_proj': (down, up, alpha / rank)}. Stops on anything it could not keep to one person."""
    found, unknown = {}, []
    for key, tensor in state.items():
        m = _NAME.match(key)
        part = _PART.get(m.group(4)) if m else None
        if part is None:
            unknown.append(key)
            continue
        found.setdefault("blocks.{}.{}.{}".format(*m.group(1, 2, 3)), {})[part] = tensor
    if unknown or not found:
        raise ValueError("This LoRA has {} parts that cannot be kept to one person, such as {}.".format(len(unknown), unknown[:3]))
    out = {}
    for path, p in found.items():
        rank = p["down"].shape[0]
        out[path] = (p["down"], p["up"], float(p["alpha"]) / rank if "alpha" in p else 1.0)
    return out


def token_ends(tokenizer, ids):
    """Where each token ends in the prompt, in characters, from decoding ever longer runs: works with any tokenizer."""
    return [len(tokenizer.decode(ids[:i + 1]).rstrip("\ufffd")) for i in range(len(ids))]


def text_span(ends, prompt, words, nth=0):
    """First and last+1 token of `words` in the prompt (their nth appearance, counted from 0)."""
    a = -1
    for _ in range(nth + 1):
        a = prompt.find(words, a + 1)
        if a < 0:
            raise ValueError("IV H3 Cast: '{}' isn't in the prompt H3 gets.".format(words[:60]))
    b = a + len(words)
    spots = [i for i, end in enumerate(ends) if end > a and (ends[i - 1] if i else 0) < b]
    return spots[0], spots[-1] + 1


def video_weights(latent_t, rows, cols, box, feather):
    """One weight per picture token, frame by frame, row by row: 1 inside the box, fading over `feather` of the width or height."""
    left, top, right, bottom = box

    def side(n, lo, hi):
        at = (torch.arange(n, dtype=torch.float32) + 0.5) / n
        if feather <= 0:
            return ((at >= lo) & (at < hi)).float()
        up = torch.ones(n) if lo <= 0 else ((at - lo) / feather + 0.5).clamp(0, 1)
        down = torch.ones(n) if hi >= 1 else ((hi - at) / feather + 0.5).clamp(0, 1)
        return up * down

    frame = side(rows, top, bottom)[:, None] * side(cols, left, right)[None, :]
    return frame.reshape(-1).repeat(latent_t)


def audio_weights(audio_t, times):
    """Sound tokens run channel by channel, each through the whole clip. `times` are shares of the clip."""
    at = (torch.arange(audio_t, dtype=torch.float32) + 0.5) / audio_t
    w = torch.zeros(audio_t)
    for a, b in times:
        w[(at >= a) & (at < b)] = 1
    return w.repeat(2)


def token_weights(layout, person, feather, use_text=True):
    """This person's weight for every token of the pass."""
    text_len, latent_t, lat_h, lat_w, audio_t = layout.signature
    w = torch.zeros(layout.seq_len)
    for a, b, kind in layout.segments:
        if kind == "text" and use_text:
            for s, e in person["spans"]:
                w[a + s:a + e] = 1
        elif kind == "audio":
            w[a:b] = audio_weights(audio_t, person["times"])
        elif kind == "video":
            w[a:b] = video_weights(latent_t, lat_h // 2, lat_w // 2, person["box"], feather)
    return w


class Person:
    def __init__(self, lora, strength, box, times, spans):
        self.lora, self.strength = lora, strength
        self.info = {"box": box, "times": times, "spans": spans}
        self._on = None

    def on(self, device, dtype):
        """The LoRA on the graphics card for this sampling run."""
        if self._on is None or self._on[0] != (str(device), dtype):
            self._on = ((str(device), dtype), {p: (d.to(device, dtype), u.to(device, dtype), s) for p, (d, u, s) in self.lora.items()})
        return self._on[1]

    def drop(self):
        self._on = None


class TokenLora(torch.nn.Module, comfy.ops.CombinedLinear):
    """Stands in for one linear layer during a pass. Adds each LoRA to its own tokens only.

    H3 sends long clips through some layers in pieces, in order, so it counts the tokens it has seen. Sparse attention
    can also be set to send them in another order; `ordered` layers read slices of one block, so a piece that doesn't
    start where the last one ended gives that away. On a run's first step sparse attention reads all of them twice, once
    to measure: after the last of `total` tokens an `ordered` layer may start again, at the very first one only.
    """

    def __init__(self, layer, adds, ordered=False, total=None):
        torch.nn.Module.__init__(self)
        self.ordered, self.total, self.top, self.next = ordered, total, None, None
        self.layer, self.adds, self.seen = layer, adds, 0  # adds: [(down, up, scale, token numbers, their weights, token numbers as a plain list)]

    def forward(self, x, *args, **kwargs):
        return self._add(self.layer(x, *args, **kwargs), x, lambda t: t)

    def linear_input_act(self, x, input_act, act_weight=None, act_eps=0.0, residual=None, residual_scale=None):
        out = comfy.ops.linear_input_act(self.layer, x, input_act, act_weight, act_eps)
        out = self._add(out, x, lambda t: comfy.ops._eager_input_act(t, input_act, act_weight, act_eps))
        return comfy.ops._linear_residual(out, residual, residual_scale)

    def _add(self, out, x, prepare):
        if self.ordered:
            here = x.data_ptr()
            if self.top is None:
                self.top = here
            elif self.seen == self.total:
                self.seen, self.next = 0, self.top
            if self.next is not None and here != self.next:
                raise RuntimeError("IV H3 Cast: sparse attention reordered the tokens. Use the sla selection with sink_conditioning exact_kv_and_rows, or turn it off.")
            self.next = here + x.shape[0] * x.stride(0) * x.element_size()
        first, last = self.seen, self.seen + x.shape[0]
        self.seen = last
        for down, up, scale, at, weight, listed in self.adds:
            lo, hi = bisect.bisect_left(listed, first), bisect.bisect_left(listed, last)  # on the CPU: asking the card would make it wait at every layer
            for i in range(lo, hi, ROWS_AT_ONCE):
                j = min(i + ROWS_AT_ONCE, hi)
                rows = at[i:j] - first
                part = prepare(x.index_select(0, rows)).to(down.dtype)
                part = torch.nn.functional.linear(torch.nn.functional.linear(part, down), up)
                out.index_add_(0, rows, (part * (weight[i:j, None] * scale)).to(out.dtype))
        return out


class CastRun:
    def __init__(self, people, feather, text_len):
        self.people, self.feather, self.text_len = people, feather, text_len
        self.passes = 0

    def __call__(self, executor, x, timestep, context, transformer_options={}, minimax_payload=None, **kwargs):
        layout = (minimax_payload or {}).get("layout")
        video, audio = x[0], x[1]
        want = (context.shape[1], video.shape[2], (video.shape[3] + 1) // 2 * 2, (video.shape[4] + 1) // 2 * 2, audio.shape[-1])
        if layout is None or layout.signature != want:
            raise RuntimeError("IV H3 Cast: H3's token layout is missing or does not match {}.".format(want))
        if context.shape[1] != self.text_len:
            raise RuntimeError("IV H3 Cast: the prompt given to this node has {} tokens but H3 got {}. Use the same prompt in both.".format(self.text_len, context.shape[1]))
        per_layer = {}
        for person in self.people:
            w = token_weights(layout, person.info, self.feather)
            at = torch.nonzero(w > 1e-4).flatten()
            weight = w[at].to(video.device, context.dtype)
            listed = at.tolist()
            at = at.to(video.device)
            for path, (down, up, scale) in person.on(video.device, context.dtype).items():
                per_layer.setdefault(path, []).append((down, up, scale * person.strength, at, weight, listed))
        swapped = []
        try:
            for path, adds in per_layer.items():
                parent_path, _, name = path.rpartition(".")
                parent = executor.class_obj.get_submodule(parent_path)
                stand_in = TokenLora(parent._modules[name], adds, ordered=name == "qkv_proj", total=layout.seq_len)
                swapped.append((parent, name, stand_in))
                parent._modules[name] = stand_in
            out = executor(x, timestep, context, transformer_options, minimax_payload=minimax_payload, **kwargs)
            wrong = [s.seen for _, _, s in swapped if s.seen != layout.seq_len]
            if wrong:
                raise RuntimeError("IV H3 Cast: a layer saw {} tokens instead of {}, so the LoRAs may have landed on the wrong ones.".format(wrong[0], layout.seq_len))
            self.passes += 1
            return out
        finally:
            for parent, name, stand_in in reversed(swapped):
                parent._modules[name] = stand_in.layer

    def sample(self, executor, *args, **kwargs):
        try:
            return executor(*args, **kwargs)
        finally:
            for person in self.people:
                person.drop()
            print("[IV H3 Cast] {} LoRAs kept to their own tokens over {} model passes".format(len(self.people), self.passes), flush=True)
            self.passes = 0


class IVH3Cast:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "model": ("MODEL",), "clip": ("CLIP",),
            "prompt": ("STRING", {"multiline": True, "default": "", "tooltip": "The same prompt H3 gets."}),
            "people": ("STRING", {"multiline": True, "default": "[]", "tooltip": 'JSON: [{"name": "Tess", "loras": [{"name": file, "strength": 0.8}], "words": [{"text": "words about her", "nth": 0}], "box": [left, top, right, bottom], "times": [[0, 0.5]]}] with shares from 0 to 1.'}),
            "feather": ("FLOAT", {"default": 0.06, "min": 0.0, "max": 0.5, "step": 0.01})}}

    RETURN_TYPES = ("MODEL",)
    FUNCTION = "apply"
    CATEGORY = "IV Studio"

    def apply(self, model, clip, prompt, people, feather):
        tokenizer = clip.tokenizer.qwen3vl_32b.tokenizer
        mine = tokenizer(prompt)["input_ids"]
        sent = [t[0] for t in clip.tokenize(prompt)["qwen3vl_32b"][0]]
        if list(mine) != sent:
            raise RuntimeError("IV H3 Cast: the prompt's tokens do not match what H3 gets.")
        ends = token_ends(tokenizer, sent)
        cast = []
        for p in json.loads(people):
            spans = [text_span(ends, prompt, w["text"], w.get("nth", 0)) for w in p["words"]]
            print("[IV H3 Cast]", p["name"], "box:", p["box"], "speaks:", p["times"], "words:", len(spans), flush=True)
            for lora in p["loras"]:
                path = folder_paths.get_full_path_or_raise("loras", lora["name"].replace("\\", os.sep).replace("/", os.sep))
                # our own copy: ComfyUI may reuse a loaded file's memory
                state = {k: v.clone() for k, v in comfy.utils.load_torch_file(path, safe_load=True).items()}
                try:
                    parts = read_lora(state)
                except ValueError as err:
                    raise ValueError("{}'s LoRA {}: {}".format(p["name"], os.path.basename(path), err)) from err
                cast.append(Person(parts, lora["strength"], p["box"], p["times"], spans))
        run = CastRun(cast, feather, len(sent))
        model = model.clone()
        kinds = comfy.patcher_extension.WrappersMP
        for kind in (kinds.DIFFUSION_MODEL, kinds.SAMPLER_SAMPLE):
            model.remove_wrappers_with_key(kind, KEY)
        model.add_wrapper_with_key(kinds.DIFFUSION_MODEL, KEY, run)
        model.add_wrapper_with_key(kinds.SAMPLER_SAMPLE, KEY, run.sample)
        return (model,)


NODE_CLASS_MAPPINGS = {"IVH3Cast": IVH3Cast}
NODE_DISPLAY_NAME_MAPPINGS = {"IVH3Cast": "IV H3 Cast"}
