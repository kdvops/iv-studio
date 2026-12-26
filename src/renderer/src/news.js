// What's new: the highlights of each version, newest first. After an update the Dashboard shows the current
// version's once, until it's dismissed; Settings → Updates lists the last few versions'.
export const NEWS = [
  {
    version: '1.3.2',
    items: [
      { text: 'Updates no longer delete files kept in the folder IV Studio is installed in. The installer sets yours aside and puts them back, and uninstalling leaves them too.' },
      { text: 'Settings won’t let you put your data, finished videos or ComfyUI inside IV Studio’s own folder. If your data is already in there, it tells you once and points you to where to move it.' },
      { text: 'Portable copies replace only IV Studio’s own files when they update, and leave everything else in the folder alone.' },
      { text: 'New to Comfy Cloud? The Cloud page and the setup wizard have a link to create an account. It’s IV Studio’s referral link, and both places say so.' },
      { text: 'IV Cloud is coming, and it’s always optional: your own graphics card, API keys and subscriptions keep working. Leave your email if you’d like to know when it opens.' }
    ]
  },
  {
    version: '1.3.1',
    items: [
      { text: 'A finish could say it was ready with no video, since 1.2.8. IV Studio now picks an upscaler your ComfyUI can run, and a finish that saves nothing shows as failed and says why.' },
      { text: 'More models in the chat: any model in your Hermes, OpenRouter models on your own key with prices, and Ollama. The ChatGPT list keeps itself up to date.' },
      { text: 'Repair frames matches the shot: it finds the clean frame just before the damage (or just after) and sends the same patch along, so the redraw copies its look. You see the frame it picked and can leave it out.' },
      { text: 'Local AI no longer misses entries in long lists, such as a character or a project.' },
      { text: 'Settings is back to how it was: the big banner, open numbered cards and the plain list down the left, which now stays when the chat is open. Find a setting is beside the tabs.' },
      { text: 'The Dashboard’s What if? box types ideas while it’s empty, from your characters’ first names, your unfinished projects and the time of year, never from your prompts. Try it uses the one showing.' },
      { text: 'Who writes the prompt is a clearer menu: what each writer does, what it uses and whether it’s ready.' },
      { text: 'Claude Opus 5.6, Sonnet 5.6 and Fable 5.2, in the chat and for writing prompts.' },
      { text: 'Real pictures in the model picker: every picture model but Flux.2 Klein shows one it made, and MiniMax H3 and Muse Video 2 have new clips.' },
      { text: 'Qwen Image 2.1’s licence is corrected: it’s non-commercial, not Apache-2.0. Check it if you’ve used the model for paid work.' },
      { text: 'Send feedback, at the bottom of the sidebar: a bug, an idea or something you love, emailed to the person who makes IV Studio when you press Send.' },
      { text: 'RunPod setup says when the GPU you picked isn’t free and offers the ones that are, with their prices, instead of sitting at 0%.' },
      { text: 'Deleting from an open shot or picture in the Library asks in front of it, not behind.' },
      { text: 'One thing at a time also unloads a writer running in LM Studio.' }
    ]
  },
  {
    version: '1.3.0',
    items: [
      { text: 'A new look on every page: each one says what you start with, what you get and what’s waiting on you. Characters are large portraits, songs look like tracks, and the Dashboard’s Waiting for you fills in much faster. Shots sorts into Pick a take, Rendering, Finals tonight and Finished, and Audio has a home where you type what you want to hear and send it to Music, Sounds, Lines or Voices.' },
      { text: 'Create starts with picture tiles that show what each choice does: eight for pictures, five for video.' },
      { text: 'Paint over a part (inpainting) is rebuilt: brush over one part of a picture, then change what’s there or put something new there, and the rest stays as it was. Pick Flux 3, Qwen 2.1, Flux.2, Krea 2 or H3 Image. Find it in Create, Picture.' },
      { text: 'One searchable model picker in Create, Anime and Repair frames, with what each model does, what it costs and a cover for every picture model.' },
      { text: 'Workflows starts with I’m starting with and groups the tools into Change a video, Bring pictures to life and Make something new. Each card shows what goes in and what comes out, what it runs on and whether it’s ready.' },
      { text: 'Repair frames, a new workflow (also in Edit when you right-click a clip): find broken frames on your PC, pick the ones to redraw, and redraw them on ChatGPT through Codex or Nano Banana 3, price first. Apply saves a new video; Undo puts the old one back.' },
      { text: 'Character LoRAs for every picture model: Flux 3, Flux.2, Krea 2, Moss, Qwen 2.1, Z-Image, SDXL and H3 Image, each with its own strength and trigger word. Create → Image has a Character choice, and film sketches use the character’s LoRA.' },
      { text: 'Projects hold your files: add pictures, videos and sound from your PC or the Library (Add to project) and use each as the cover, a face, a place, a prop, the product, the music or a clip in the cut.' },
      { text: 'A friendlier chat, with a model picker for Claude, ChatGPT, Hermes and Local AI and each model’s own effort and speed. The page’s How it works button no longer hides under the chat.' },
      { text: 'Old renders left waiting after a crash or restart no longer keep their shots under Rendering: an unfinished render counts for a day, or while ComfyUI is running it.' }
    ]
  },
  {
    version: '1.2.9',
    items: [
      { text: 'Anime, a new workflow: pick a drawing style (each shows a sample), palette, drawings per second, tempo and dialogue language once, then make every scene in that look on Kling 4.5, Seedance 2.5, MAGI-2, HappyWan or Muse Video 2, price first. IV Studio re-times each take on your PC so it moves like hand-drawn animation.' },
      { text: 'Swap a person with Muse Video 2: Replace → Swap people → Muse 2 edit puts your video and one person into Muse’s new Edit a clip mode in Create. One take as long as the clip (4 to 30 s), 720p, the clip’s sound kept, on your Higgsfield plan or a fal.ai key, price first.' },
      { text: 'Film with Kling 4.5 and Muse Video 2: a shot’s Filmed with offers both, Film writes the shot’s prompt in that model’s own form, and Film it shows the price first.' },
      { text: 'Kling 1080p finishes on the Higgsfield plan work again (in 1.2.8 they stopped with “Higgsfield’s CLI didn’t answer in time”). fal.ai finishes were never affected.' },
      { text: 'The More models card shows one model at a time instead of the whole list, and Kling 4.5 and Muse Video 2 now have clips of real takes in its window.' }
    ]
  },
  {
    version: '1.2.8',
    items: [
      { text: 'Swap a person with H3 itself: Replace → Swap people → H3 edit puts your video and one person into Create as a reference shot. Look at the video and the picture has your writer describe who goes where and what happens, then you hunt, pick and finish as usual. The moves, place and sound stay; Remake (Viggle) is still the way to change voices.' },
      { text: 'Deroping, opt-in: a new row in Finish cleans up fast motion and faces far away. Its model is CC BY-NC 4.0 (non-commercial only), so IV Studio shows that licence and installs nothing until you tick it; the row restarts ComfyUI and downloads the model for you.' },
      { text: 'A sharper finish with the 2D latent upscaler, Seed Hunter v3.6’s pick: Settings → Your PC → Latent upscaler, with a sharpness from 1 to 6 and Download the 2D model (364 MB). Finishes use it whenever it’s there, and the 3D one otherwise.' },
      { text: 'Finish a take while the hunt is still running: takes show as each one is saved, and Finish asks about the other takes, Let them finish or Stop them now (the takes already made are kept).' },
      { text: 'Continue is quicker and safer: 6 steps instead of 8 (the same look in our tests, about 30% quicker), sources with no sound or mono sound continue cleanly, and New part only saves just the new part of a continued final.' },
      { text: 'New in Create → More models: Kling 4.5 (cheap 480p drafts to hunt, Kling 1080p to finish the one you pick) and Muse Video 2 (720p with sound, 4 to 30 s), on your Higgsfield plan or a fal.ai key, with the price shown first. More models now opens as a window, with a short clip of a real take for most models.' },
      { text: 'Ask the chat for a Nano Banana 3 picture on your Higgsfield plan or a fal.ai picture: it shows an Allow card with the exact price first, and nothing is made or spent without it.' },
      { text: 'Picture LoRAs for a film, each at its own strength, for its sketches, faces, places and look book, plus a Checkpoint pick when your PC has more than one of the family. Thanks for #128.' },
      { text: 'Sketches only name who’s in the shot, and H3 Image sketches follow H3 Image’s own guide (thanks for #125). Films in another language send the place and props to H3 in English, so H3 stops reading the description aloud; spoken lines stay as you wrote them (thanks for #126).' },
      { text: 'Node packs IV Studio installs now carry ComfyUI-Manager’s own record, so Manager stops calling them an invalid installation, and Install missing node packs fixes the ones already there (thanks for #130). Unload before renders only counts a real yes, has its own Unload address and checks the GPU’s memory (thanks for #98).' },
      { text: 'Train more from the queue stays on the place and card the run trained on, instead of a paid cloud GPU. Thanks for #134.' },
      { text: 'AMD cards: with the AMD crash guard on, Film it, Retry failed shots and every other tool send one H3 render at a time, so the guard frees memory before each. Still a workaround for a crash inside ComfyUI. Thanks for #94.' },
      { text: 'Sound for part of a clip: effects, ambience or both, starting from the render’s own sound, from Edit or Sounds → For part of a video. Thanks for the idea in #60.' },
      { text: 'Settings → Space shows what IV Studio’s files take up and clears old previews, leftovers and takes you didn’t pick to the Recycle Bin, after showing every file. Report a problem (on failed renders and in Settings → About) makes a report with no prompts, names, keys or folders in it. Save as file takes a film to another PC as one .ivproject file.' }
    ]
  },
  {
    version: '1.2.7',
    items: [
      { text: 'A new way into Incognito: switching it on opens its own window, with the IV eye closing, that says what stays private, what comes along and where renders save, and lets you pick the AI model that writes your prompts right there (one setting, shared by both spaces).' },
      { text: 'Lock Incognito with a PIN or Windows Hello, keep it black in screen shares and OBS, hide it with a panic key, and leave it on its own when you stop using IV Studio (Settings → Incognito lock).' },
      { text: 'Incognito keeps more to itself: renders move out of ComfyUI’s folders, Local only keeps everything on your PC, exports lose their prompts and settings, and Shred Incognito deletes it all (Settings → Incognito).' },
      { text: 'Talk instead of typing: click the mic in a box, or hold Ctrl+Win in any box, and IV Studio’s own speech engine on your PC writes it in (Settings → Voice typing).' },
      { text: 'Image page: Edit / Reference. Make a new picture from several references (people, objects, places, a style) in the shape you pick, on every model that takes references.' },
      { text: 'Find LoRAs with AI: say what you want, or use what you’re making, and your own prompt writer plans the search, IV Studio looks through your LoRAs, Civitai and Hugging Face for ones that fit your model, and your writer says why each fits. Nothing downloads without your click.' },
      { text: 'Select several and delete in the Library, Shots, the Image page and a shot’s runs: a warning shows exactly what goes and what stays, files go to the Recycle Bin, and anything still rendering is left out.' },
      { text: 'How it works on every page: each page and tool has a short tour behind a round ? that blinks once, with a new card that always fits its words. Plus a new welcome with tall picture cards, and a new guide (PDF) written for 1.2.7 with real screens of every part of IV Studio.' },
      { text: 'One crowded shot no longer stops the storyboard: sketches send only as many pictures as the drawing model takes and describe the rest in words, a shot that can’t be drawn says why while the others still draw, and a made-up role who doesn’t speak can be taken out with Not in it. Thanks for #116.' },
      { text: 'Sketches look like the shot: references named the way each model expects, only the first moment, each person once, no writing on screens. Film text in another language is turned into English for the sketch only. Qwen Image 2.1 sketches at about 1 MP, and Best on this PC names the model it really uses. Thanks for #118 and #114.' },
      { text: 'Props show up in sketches and are found more easily (plurals, joined words, other names, the prompt too); add or remove a shot’s props in the shot pop-up. Redraw every sketch draws the whole storyboard again and keeps your edits. Thanks for #119 and #117.' },
      { text: 'Spoken shots fit H3’s pace: Film it plans and fits shots to their lines, warns when a shot is far longer than its line, ranks takes that repeat the line or add words lower, and the editor ends each spoken shot just after its line. Thanks for #120.' },
      { text: 'Voices for made-up roles: pick a voice or add a 5 to 15 s sample on the role’s Cast card. The new Spoken lines setting (per film and per shot) uses a locked recording or the role’s voice sample as a reference. Thanks for #121.' },
      { text: 'Train a style: a style LoRA from your pictures and clips with Fizgig’s style recipe, ready in Create’s LoRA tray. Your local writer can write missing training captions, and trainings can wait in a queue; a paid one only starts with your OK for its price. Thanks for #86.' },
      { text: 'Cloud: Test checkpoints and Choose one work with renders in the cloud and no ComfyUI on your PC (#109), a full volume says so in plain words (#110), “LoRA missing” follows what’s really on your volume, with Check again (#111), and engine cards say Cloud GPU · by the second when renders go to the cloud (#113).' },
      { text: 'Settings: Interface size for big and ultrawide screens, 100% or Compact (#115); Unload before renders for an OpenAI-compatible writer such as Strata (#98); and on Windows with an AMD card, the AMD crash guard, a workaround for ComfyUI’s known H3 crash there (#94). Also: the How it works card stays inside the window (#108), and New music video says why Cut it into scenes didn’t work (#112).' }
    ]
  },
  {
    version: '1.2.6',
    items: [
      { text: 'The Library shows how everything was made: prompt, negative prompt, LoRAs, seed, steps, sampler and scheduler, model file and more (style, lyrics, tempo and key for songs), with Copy all. For a shot made in Create or a picture set, Use these settings opens Create with all of it filled in, the same seed too; Re-roll does the same with a new seed.' },
      { text: 'Delete from the Library: shots, sequences, one picture or a whole set, songs, sounds, voice lines, effects and edit exports, after one confirmation. A deleted shot’s video files stay in ComfyUI’s output folder.' },
      { text: 'Incognito always starts off: IV Studio opens in your normal space even if you closed it in Incognito. Turn Incognito on from the top bar once it’s open; closing IV Studio turns it off again.' },
      { text: 'Character training on RunPod works again: training pods, and the pod that fetches old checkpoints, now start through RunPod’s current API, on your iv-studio-train volume and training set as they are. Downloading more checkpoints no longer starts a second pod. Thanks for #100.' },
      { text: 'Retry the shots a crash lost: after a PC or ComfyUI crash, Film it shows Retry the N failed shots (and Retry failed on each scene). The lost free shots on this PC are filmed again exactly as they were, same prompt, pictures, takes, size and seed. Paid and cloud shots are left alone, with the reason. Thanks for #86.' },
      { text: 'Settings that didn’t stay now stay: the OpenRouter key and model, the Hugging Face token for cloud renders and Comfy Cloud’s own key. If you added one before, add it again: OpenRouter in Settings → Providers, Hugging Face and Comfy Cloud on the Cloud page.' },
      { text: 'The update pop-up looks at ComfyUI again instead of saying it isn’t running when it is (thanks for #101). And with the ComfyUI desktop app, whose ComfyUI-Manager 4 is built in, IV Studio no longer offers an Install ComfyUI-Manager button that comes back after every restart; update ComfyUI and its node packs with the Manager button in ComfyUI itself for now (thanks for #94).' }
    ]
  },
  {
    version: '1.2.5',
    items: [
      { text: 'Your Higgsfield renders in the Library: sign in to your Higgsfield plan in Settings → Providers and turn on Show my Higgsfield renders in the Library. Videos, pictures and sounds you make on Higgsfield’s website, app or MCP show up with a Download button, and Download new ones automatically saves each new one to your PC. Listing and downloading cost nothing.' },
      { text: 'The GPU meter in the title bar now reads your graphics driver, the same number Task Manager shows, so it no longer reads several GB low during a MiniMax render, and it keeps updating while ComfyUI is busy. Hover it to see how much of that ComfyUI holds.' }
    ]
  },
  {
    version: '1.2.4',
    items: [
      { text: 'Finals, an overnight list: Finish tonight and Run again tonight put a shot on Finals in the renders tray. Finals run one at a time at the time you set, or when you press Start now, and only when ComfyUI is free, so drafts always go first. A lost free final goes again once; paid ones ask for their own OK. Film it can put every picked take on Finals in one go. Thanks for #86.' },
      { text: 'New in Create → More models: HappyWan, Alibaba’s newest Wan, 2 to 45 seconds at 480p to 1080p with sound. And Nano Banana 3 in Create → Image. Both run on your Higgsfield plan, a fal.ai key or Comfy credits, show their price and ask once.' },
      { text: 'Write it for me follows each model’s own guide now: MAGI-2, HappyWan, LTX 2.5 and every fal.ai picture model get prompts the way their makers write them, and the local writer gets each one right.' },
      { text: 'Reference cards: click a picture, clip or sound in References (or Image → Edit) to turn it over and say who it is and what they do in this shot. IV Studio fills them in when your writer can see pictures, and every writer uses them.' },
      { text: 'LoRAs: click one in the tray to see what it is, and drag them (or Alt+Left and Alt+Right) to set the order they’re applied in.' },
      { text: 'The local writer now starts itself on Windows, with a Booting up Your Local AI bar while it loads. ComfyUI updates work with the newest ComfyUI-Manager (thanks for #85), and a fal.ai key saves again.' }
    ]
  },
  {
    version: '1.2.3',
    items: [
      { text: 'Updating ComfyUI and your node packs is one button now. IV Studio checks by itself (a couple of minutes after it opens, then twice a day, only while ComfyUI is on this PC and idle) and shows an Updates chip beside Settings when something is waiting. Settings → ComfyUI updates has Update all: it saves a snapshot, updates every pack and ComfyUI, adds IV Studio’s own packs, restarts ComfyUI once and checks again. Undo last update puts it all back. A switch there turns the checks off.' },
      { text: 'Create → Shape and size → How → No upscale: one video, rendered once at the size you pick (0.4 to 2 MP, marked 480p, 720p and 1080p), with no previews and no upscale.' },
      { text: 'Settings → Your PC → One thing at a time, for PCs with room for only one: the director’s thinking and ComfyUI’s renders take turns, and the director films and reviews one free shot at a time. Off unless you turn it on. Thanks for #77.' },
      { text: 'Settings → Your PC → Free memory after a render (on): when a render and anything it started are done and nothing else is waiting, ComfyUI unloads its models.' }
    ]
  },
  {
    version: '1.2.2',
    items: [
      { text: 'Sequences: a shot with no spoken line stays quiet. With a voice sample on, it used to fill with stray words from the sample; now the sample is left off that shot. Shots with a line start it straight away. This needs IV Studio’s node pack 4: press Install missing node packs in Settings → Setup, then restart ComfyUI. Thanks for #77.' },
      { text: 'Create → Advanced: pick the text encoder and the VAE, for video and for pictures (Create → Image → More). Each starts on the workflow’s own file, with the ones made for that model listed first.' },
      { text: 'Edit: right-click a clip and choose Sound for this stretch… to make a sound effect or an ambience for just that part, with Stable Audio 3 on your ComfyUI. It lands on a free audio track at the right spot. Thanks for #60.' },
      { text: 'Right-click works like any other program: Cut, Copy, Paste, Paste as plain text, Select all and spelling fixes in text boxes, Copy on words and pictures, Copy link on links.' },
      { text: 'When ComfyUI stops answering, IV Studio says so and offers Restart ComfyUI instead of waiting. Pages also use the whole width of a wide window.' },
      { text: 'Smaller fixes: switching between H3 Image and H3 video frees ComfyUI’s memory first, so the next job doesn’t stall; Finish uses the enhancer you saved in Settings → Your PC → Enhancer; sequences offer 4 or 8 steps; and the Dashboard’s poster says Edit (thanks for #75).' }
    ]
  },
  {
    version: '1.2.1',
    items: [
      { text: 'A new Dashboard, in the same poster rows as Shots and Projects: start something with one click, pick up your latest work (videos play when you point at them), and your cast as big face posters. Click a face for a new shot with them, or Say a line.' },
      { text: 'The welcome setup is softer and moves: rounded cards that lift and tick when you pick, steps that slide the way you’re going, and a line that fills as you go. Reduce motion in Settings → Accessibility keeps it still.' },
      { text: 'Create → Image: pick the sampler and the scheduler under More, from everything your ComfyUI offers. Each model starts on its own (shown first, marked “its own”), Back to its own puts it back, and Again uses your pick. Your agent can pick them too.' },
      { text: 'Incognito keeps its own Create: a prompt or LoRA from Incognito no longer shows up in the normal app, or the other way round. What you type in Incognito is kept only while it’s open and never saved to disk; templates you save there stay in Incognito.' },
      { text: 'Edit: the Program monitor keeps its picture when you pause and after a split, instead of flashing black.' }
    ]
  },
  {
    version: '1.2.0',
    items: [
      { text: 'New in Create: More models. Beside MiniMax H3, pick MAGI-2 (1080p with sound, 4 to 30 seconds), Seedance 2.5 or LTX 2.5. MAGI-2 and Seedance carry your characters: their pictures, their look in words, and what each picture is for. Every paid take shows its price and asks before it runs.' },
      { text: 'New: Settings → Providers, where you choose who runs the paid models. Press + Add provider and pick one: your Comfy account, your Higgsfield plan, a Higgsfield API key, a fal.ai key or an OpenRouter key. Each is set up in its own pop-up and listed once it’s ready; Edit takes a new key, signs you in again, or removes it.' },
      { text: 'fal.ai, on your own key: Seedance 2.5 at every quality, including cheap 480p Draft takes. Hunt with up to three Drafts, then finish the one you pick at 1080p. And five picture models in Create → Image: Nano Banana 2.1, Seedream 5.5, FLUX 3, GPT Image 2.6 and Ideogram 4.6, each priced per picture and confirmed first.' },
      { text: 'OpenRouter as a prompt writer: one key for Gemini, Claude, GPT and hundreds more. Pick the model in Settings → Prompt writer, with Gemini first in the quick picks. Thanks for asking for Gemini in #54.' },
      { text: 'The queue: line up many renders at once across this PC and your providers. Add to queue from Create, then Start all from the render tray, with one confirm that keeps each provider’s money apart.' },
      { text: 'Projects asks What are you making?, one question at a time: a short film, a commercial (from your website, with a brand kit, your product photos, captions and an end card) or a music video. Every shot can have its own model, and paid shots go through the queue with one confirm.' },
      { text: 'A crew that works with you on a film: an art department that keeps its look, one music track for the whole film, and a reviewer that watches each take. The editor cuts the takes on the beat, fits the music, matches colour, keeps captions in frame and watches its own export.' },
      { text: 'Direct it: the director takes a film from its storyboard to a finished cut, step by step, and tells you what it did in the crew notes. Write a note to the crew, like “end on her smile”, and the right person picks it up.' },
      { text: 'A new look. Projects, Shots and Edit open on rows of posters you can scroll with the wheel or arrows; covers are picked for you and you can set your own. The editor has one big monitor with Source and Program tabs, clearer tools and a tall picture track. + New is easy to find, and pages use the whole width of a wide screen.' },
      { text: 'Chat: every reply has a Copy button that copies it whole, Markdown and all. Thanks for the idea in #66.' }
    ]
  },
  {
    version: '1.1.29',
    items: [
      { text: 'Storyboard sketches drawn with Qwen Image 2.1 keep your film’s shape (16:9, 9:16 and the rest) instead of taking the shape of the first face picture.' },
      { text: 'Continue and Extend work with long or sharp clips: a video over ComfyUI’s 100 MB upload limit goes up as a smaller copy (same size, frame rate and sound), and your own file is untouched.' },
      { text: 'Create: Write it for me and the idea bar keep what you typed when you switch between Video and Image. On Image, the Size and How many buttons keep their own size next to the Seed picker.' },
      { text: 'The renders tray lets go of what’s gone: Stop takes a render off the list (if ComfyUI couldn’t be reached it stays, and says so), and a render whose shot or pictures you deleted leaves the list and its ready drop leaves the corner, instead of waiting forever or opening a blank picture.' },
      { text: 'The Windows installer and app are now signed by Hollis Organization Inc.' }
    ]
  },
  {
    version: '1.1.28',
    items: [
      { text: 'New on Lines: How it’s said. Give a line a style in words (“whispering, out of breath”), and set CFG and steps, VoxCPM2’s own controls. Each line lists what it used, and Say it again brings it back. Left alone, lines are said as before.' },
      { text: 'New in Setup: mark a model, node pack or character you don’t use as not used, or set MiniMax H3’s models aside in one go if you make LTX or picture work only. They move to a Not used card and stop counting as things to fix.' },
      { text: 'Your Pictures: the picture viewer’s buttons stay inside the window, and a long model name wraps instead of scrolling sideways.' }
    ]
  },
  {
    version: '1.1.27',
    items: [
      { text: 'New: Write it for me on the Images page. Say what you want in plain words and it writes the prompt the way your picture model reads prompts. Krea 2, Flux.2, Flux 3, Qwen Image 2.1, Z-Image Turbo, Moss, SDXL (Pony and Illustrious too), MiniMax H3 Image, ChatGPT Images and H3 stills each have their own guide, from their makers’ own advice. Leave the idea empty to rewrite the prompt that’s there for the model you picked.' },
      { text: 'For an edit, it looks at your pictures and writes the change the way that model wants it. SDXL and Moss get a negative prompt too (under More), and LoRA trigger words stay at the front. Pick who writes from its menu: the local writer, Claude, ChatGPT, Hermes or your OpenAI-compatible server.' },
      { text: 'Seed: choose Random each time or Fixed, on Create (now out in Shape and size) and on Images. Fixed keeps one number, so the same settings give the same result; on Images it starts from your last picture’s seed.' },
      { text: 'The renders tray closes the way you’d expect: its × button, Escape, or a click anywhere else.' }
    ]
  },
  {
    version: '1.1.26',
    items: [
      { text: 'New: when you start a render anywhere (a shot, a picture, a sequence, Keyframes, a music video, an effect, a song...), a window shows it working, and you can close it and keep exploring. Bored? Play Frame Hunt in it while you wait. When it’s ready, a drop lands in the corner on any page: click it to crack it open and see what you made.' },
      { text: 'Too much? Settings → Accessibility turns the render window off, and makes the ready drop Simple (nothing moving) or Just a notice. The welcome setup asks too, and Reduce motion keeps it calm.' },
      { text: 'The render tray in the corner lists everything rendering and ready, from every tool: watch it, open it, or stop it. Opening a finished shot also offers Again (a new seed) and Finish take.' },
      { text: 'Quick finals on Create: One final setups in one click, and save your own. Each tool remembers its own writer, and a shot’s page says who wrote its prompt. Quiet hours (Accessibility) hold the celebrations until you’re back. Frame Hunt keeps your best.' },
      { text: 'Less scrolling on Create: fold any step to one line (Fold, then Change to open it), and the bar at the top lists every step with what you chose. Click one to go straight there. Your folds are remembered. Shape and size is shorter too: preview size, takes, quality and seed sit under Advanced, whose line shows what they’re set to.' },
      { text: 'Every video gets a new seed each run, as pictures do, so shots no longer all start from the same noise. Each shot keeps the seed it used; type one under Advanced to use it every time.' },
      { text: 'RunPod setup downloads the H3 models much faster: each file comes down over 16 connections at once, and a download that stops carries on where it left off. If it’s still slow, the setup shows the speed and what waiting would cost, and offers to stop the GPU while keeping what’s downloaded. And it never swaps your GPU for a pricier one: if yours is taken it uses one that costs the same or less, or tells you what’s free and what it costs.' },
      { text: 'New in Create: One final. Pick it under Shape and size → How and H3 renders one take and finishes it at full size straight away, with no previews to pick from. Choose the final size (2 MP by default) and what runs after it: None, DLSS 5 or SeedVR2.' },
      { text: 'Same as photo: in First / last frame, the Photo tile makes the shot in your first frame’s own shape (a 4:5 portrait stays 4:5) instead of stretching it to 16:9 or another tile.' },
      { text: 'Finishing a take: the Enhancer now has None, for the full-size video exactly as it comes out. The Finish window also says what each setting does, and Sound reads New sound, The take’s sound or My recording.' },
      { text: 'Workflows: an Example button on the cards shows a short clip made in IV Studio, what went in and what came out, with Try it to open the tool.' },
      { text: 'Write it for me has a menu in its corner: switch between the local writer, Claude, ChatGPT and Hermes right there. It’s the same choice as Settings → Prompt writer.' },
      { text: 'Choose what the top bar shows: Settings → Top bar → Customize top bar. Hide the cloud cost (the GPU time can stay), the GPU and memory meter, Chat, Incognito and more.' },
      { text: 'Fixed: finishing a First / last frame or Keyframes shot with no character could change the face (green eyes came out brown). The full-size pass is now light enough to keep it.' },
      { text: 'Fixed: a render ComfyUI lost (it restarted, or its queue was cleared) now shows as failed with Try again, instead of waiting for good.' },
      { text: 'Fixed: Ollama’s window kept opening again after you closed it. IV Studio now starts Ollama hidden when the free writer needs it, and only when it can actually answer on that address.' }
    ]
  },
  {
    version: '1.1.25',
    items: [
      { text: 'New: Replace swaps the voice too. When you swap someone for a character with a saved voice, the new person says the same words at the same moments in that voice, and H3 speaks them as it remakes the video, so the lips follow the new voice. Pick the voice per person (a character’s own voice is chosen for you), check the words in “The voice”, change a line or untick it, or keep the original voice.' },
      { text: 'Rebuild swaps the voice too: the person painted in speaks in their saved voice, each remade shot’s lips follow its piece of it, and the first cut puts the new voice on A1. Speech only for now: a song isn’t sung in the new voice yet.' },
      { text: 'The room sound stays under the new voice: the first time, IV Studio adds a voice splitter (Demucs, about 120 MB) to its voice engine. Replace’s node pack has an update for this; Settings → Setup offers it.' },
      { text: 'Fixed: opening two pages that list voices at once could make a character’s ready-made voice twice.' }
    ]
  },
  {
    version: '1.1.24',
    items: [
      { text: 'New: Animal Cam (Workflows). Animal videos that look filmed on a phone, in seven steps: your animal and its reference sheet (made here from a pet photo or from words), the idea, who’s filming, the place and people, what happens, the sounds, then a checklist before you film. Three takes on H3, pick one, finish it, and get a vertical phone-style clip.' },
      { text: 'Animal Cam’s “What broke?” points at the one setting behind each common fault (size drifting, the outfit changing, slow motion, a wrong sound), so you change one line and film again.' },
      { text: 'Fixed: Start ComfyUI stayed on “Starting…” for up to 6 minutes when your launcher asks something before it starts ComfyUI (GitHub #50). Stop waiting ends the wait, and so does Check again in Settings → Setup.' },
      { text: 'Each run on a shot’s page shows when it finished (GitHub #49).' }
    ]
  },
  {
    version: '1.1.23',
    items: [
      { text: 'Join The IV Newsletter from Settings → The IV Newsletter: one email a week from Matt about what’s new in the IV apps, how things are made, and free tools. Nothing is sent unless you type your email and press Join, Kit sends a confirm email first, and IV Studio doesn’t keep your address.' },
      { text: 'New copies also offer it once at the end of the welcome setup, with Not now. Your projects, characters and settings are left exactly as they are.' }
    ]
  },
  {
    version: '1.1.22',
    items: [
      { text: 'Refine faces keeps the face steady: with the H3 FaceRefine Plus node pack, the redrawn face no longer slides on the head, and it stays in the shot’s colours. On our test shots the wobble dropped by a third to more than half, and the finish takes seconds instead of minutes.' },
      { text: 'Settings → Setup offers H3 FaceRefine Plus under Node packs: Install missing node packs, then restart ComfyUI. Without it, Refine faces works as before.' }
    ]
  },
  {
    version: '1.1.21',
    items: [
      { text: 'Fixed: Qwen Image 2.1 failed with “normalized_shape=[4096] … got … 2560” when the only Qwen3-VL text encoder in ComfyUI was one sold as 8B that is really the 4B (GitHub #46). IV Studio now uses only ComfyUI’s own qwen3vl_8b_int8_convrot and offers to download it.' },
      { text: 'Fixed: “← Workflows” on Replace showed “Cannot read properties of null (reading ‘path’)” instead of going back (GitHub #47).' },
      { text: 'Fixed: the hover underline of “← Keyframes” (and “← Music videos”) ran the whole width of the window (GitHub #48).' },
      { text: 'LoRAs from Civitai for every picture model: Moss and MiniMax H3 Image have their own Civitai categories now, and Flux.2 Klein, Flux 3 Klein, Krea 2, Z-Image and SDXL also show LoRAs made for their base, Turbo and NoobAI versions.' },
      { text: 'Music video and Keyframes have their own pictures on the Workflows page.' }
    ]
  },
  {
    version: '1.1.20',
    items: [
      { text: 'New: Keyframes (Workflows). Pictures in order become one video: one smooth take through up to six pictures, or a chain of moves that carries the motion from one to the next. Loop back to the first, then Make the edit.' },
      { text: 'Characters are now full character pages: their look in words, pictures from every side with a role each, voice, and their LoRAs. Each model uses what it can: H3 their LoRA (or their face picture when they have none), Seedance their pictures and look.' },
      { text: 'New character: start from photos, a LoRA you have, a RefMod or a description. A character with only pictures works in H3 shots too.' },
      { text: 'Seedance 2.5 Flash: Flash · 480p and Flash · 720p, cheaper and quicker. It appears once your ComfyUI has it.' },
      { text: 'First renders: choose how many megapixels the first takes are, everywhere (Settings → Your PC, and on each page that hunts).' },
      { text: 'Updating IV Studio can update ComfyUI and your node packs too: the update pop-up shows what’s new for each and lets you pick. A snapshot first, and Undo in Settings → Setup.' },
      { text: 'Back and forward buttons in the title bar (Alt+Left and Alt+Right too), and a sidebar that folds to page icons.' },
      { text: 'The app says Claude and ChatGPT for your agents. The title bar drops the graphics card’s name, and Incognito has a new switch.' },
      { text: 'Fixed: an update could stop with “Failed to uninstall old application files … : 2” when one of IV Studio’s files was in use (GitHub #45). It now closes what’s using them and carries on.' }
    ]
  },
  {
    version: '1.1.18',
    items: [
      { text: 'New: Music video (Workflows). Pick a song; IV Studio finds its beat and parts and cuts it into scenes on the bars. Your cast sings and plays along to each scene’s own stretch of the song, and Make the edit lays the finished scenes over the song.' },
      { text: 'Music video references: add pictures of people, products, places or things, and pick which scenes show them. A product keeps its shape, colours and label.' },
      { text: 'The welcome wizard fits the window: no more scrolling. A step with a lot in it shows a page at a time.' },
      { text: 'Fixed: ChatGPT refused IV Studio’s tools when its approvals were off (GitHub #44).' },
      { text: 'Fixed: a sequence’s story shot count went back to 3 if you left while it was writing (GitHub #43).' },
      { text: 'Fixed: the infinitevariance.ai link at the bottom of the sidebar could wrap onto two lines (GitHub #42).' }
    ]
  },
  {
    version: '1.1.17',
    items: [
      { text: 'Fixed: Render in the cloud instead (in Check my PC, without an NVIDIA card) opened a blank page. It opens the Cloud page now.' }
    ]
  },
  {
    version: '1.1.16',
    items: [
      { text: 'Local AI in the chat: pick it beside Claude, ChatGPT and Hermes and the chat runs on a model in your own Ollama, free and on your PC. It has IV Studio’s everyday tools and the same Allow cards.' },
      { text: 'Create remembers your last setup: it opens the way you left it or last ran it. + New starts over.' },
      { text: 'Create templates: Save as template keeps a setup under a name (the prompt and files only if you want), and Templates fills the form from one. On Video and Image.' },
      { text: 'The live preview says when a render started with the switch off, instead of a confusing message about KJNodes.' }
    ]
  },
  {
    version: '1.1.15',
    items: [
      { text: 'IV Hivemind: click the IV logo at the top left to open it. IV Studio knows the profile you picked in Hivemind, its chat reads your IV memory, and work can be handed between IV Studio, IV Outreach and IV Signal.' },
      { text: 'Live preview for everything that renders on your PC: shots, sequences, pictures, effects and more. Turning it on or off between hunting and finishing doesn’t lose your takes.' },
      { text: 'Sequences: One take is Plain by default (it plays your shots as written), or With references (a face picture, more pictures of the person, and a voice sample or shot 1’s own voice). Shot 1 can start from a picture.' },
      { text: 'Sequences: Write it for me keeps going if you leave the page, and your ideas and story are saved.' },
      { text: 'Fixed: MiniMax H3 Image could only make one picture at a time, and a deleted sequence stayed on the Dashboard and in the Library.' }
    ]
  },
  {
    version: '1.1.11',
    items: [
      { text: 'LTX 2.5, a second video model on your PC: pick it in Create → Video beside MiniMax H3. Quick takes with sound, good for cartoons and animation, from words or a first frame, 2 to 20 seconds.' },
      { text: 'Refine faces: Enhance on a finished shot redraws small faces at full size, matched to the character.' },
      { text: 'Projects: each film picks its video model, picture model and speed, every shot keeps a seed, and Open in Create gives a film shot every one of Create’s controls (its takes come back to the storyboard).' },
      { text: 'Projects: outfits keep the same clothes in every sketch and shot, and Check continuity looks at the sketches too.' },
      { text: 'Fixed: DLSS 5 finishes failing with “Could not find VE_CLI.exe”. Install missing node packs now downloads its runtime.' }
    ]
  },
  {
    version: '1.1.10',
    items: [
      { text: 'ChatGPT Images in Create → Image: if ChatGPT is installed and signed in, pick ChatGPT Images beside your ComfyUI models. It makes pictures from a prompt or edits one (up to four pictures), in any shape, on your own ChatGPT plan, even with ComfyUI off.' },
      { text: 'Your agent can make ChatGPT pictures too (make_image with model chatgpt-images).' }
    ]
  },
  {
    version: '1.1.9',
    items: [
      { text: 'Fixed: the LTX-2.5 models for Dub, Clean plate, Day to night, Add water and SDR to HDR failed their checksum and were deleted after downloading. They download and verify now.' },
      { text: 'The storyboard keeps every line of your script: a line the writer left out gets a shot of its own, and the board says so.' },
      { text: 'Setup can download the three files for training a character on your own graphics card (Characters → Train your own → This PC).' },
      { text: 'More reliable model downloads: every model is pinned to an exact version and checked, and on a Linux or Mac ComfyUI every kind of job finds models kept in folders, not only shots.' }
    ]
  },
  {
    version: '1.1.8',
    items: [
      { text: 'More than one character in a shot: in Create’s “Who’s in it”, click several. The first leads with their trained look; the others come along as their face pictures, and Write it for me names them.' },
      { text: 'Fixed: the storyboard of a long film stopped with “The writer returned something unreadable”. Long scenes are planned in parts, and if a writer’s answer is cut short anyway the board keeps what it finished and says so.' },
      { text: 'Fixed: H3 files kept straight in diffusion_models (not in a “Minimax H3” folder) showed as installed but failed to render. IV Studio now uses each model’s name as your ComfyUI lists it.' },
      { text: 'Hermes errors in the chat show Hermes’s own details, not just “Internal error”.' }
    ]
  },
  {
    version: '1.1.7',
    items: [
      { text: 'A simpler welcome: it starts by asking how much you know about AI video. New to it? Everyday words, fewer choices, and IV Studio picks the settings for you. Then name yourself, your helper and your colour, and it checks your PC.' },
      { text: 'The Cinematography menu shows a picture for every setup: the same scene with each film stock, lens, light, camera move and mood, so you can see the difference before you pick. It opens from a new Cinematography button.' },
      { text: 'Hermes can write your prompts: pick it in Settings → Prompt writer, beside Claude and ChatGPT.' },
      { text: 'Start from an example and Stage it on a board open as pop-ups on Create.' }
    ]
  },
  {
    version: '1.1.6',
    items: [
      { text: 'Fixed: Write it for me said Unknown writer "h3" when H3 was the shot’s model (for example after Use in a shot). It uses the writer from Settings again.' },
      { text: 'The editor’s razor (C) is a red katana now: a dashed line shows where it will cut, and each cut slashes the clip in two.' },
      { text: 'Pick a colour: red (the default), blue, purple, orange or Dark (greys only), in Settings → Accessibility or when IV Studio first opens. Buttons, highlights and the artwork all follow it.' },
      { text: 'Name your agent, and tell it your name: when IV Studio first opens or in Settings → You and your agent. It answers to its name in the chat and on the Dashboard, and runs on Claude, ChatGPT or Hermes, your pick.' },
      { text: 'Select, Ripple and Roll have their own red cursors too, in the katana’s style.' },
      { text: 'Replace leads the Workflows page.' },
      { text: 'Scroll bars in the app’s colours, the sidebar fits short windows, and Setup no longer scrolls sideways.' },
      { text: 'Fixed: on a narrow window the chat’s close button was cut off at the edge, and the live preview sat over the chat’s message box. The chat’s header now fits, and the live preview keeps to the left of the chat.' }
    ]
  },
  {
    version: '1.1.5',
    items: [
      { text: 'Fixed on Windows: when IV Studio had to start Ollama itself, a terminal window opened every time Ollama loaded a model (with Library search on, after each new render). IV Studio now starts Ollama through its own tray app, or hidden.' }
    ]
  },
  {
    version: '1.1.4',
    items: [
      { text: 'Hermes in the chat: pick Hermes beside Claude and ChatGPT, and your own Hermes Agent works in IV Studio with every IV Studio tool, on the model you chose in Hermes. Anything Hermes would run outside IV Studio is declined.' },
      { text: 'History: a tab in the chat lists your earlier conversations, newest first, with which agent and when. Open one to carry on where you left off.' },
      { text: 'And the other way round: the IV Studio plugin for Hermes (github.com/hollisorg/hermes-iv-studio) makes Hermes’s own video and picture tools render here, on your GPU, for free.' }
    ]
  },
  {
    version: '1.1.3',
    items: [
      { text: 'Talk to the chat: press the mic, say what you want, and press send. IV Studio’s own speech recognition writes it down on your PC. Talking while the agent works stops its answer and sends your new words.' },
      { text: 'Read aloud: the speaker in the chat’s header reads each reply in one of your voices (Audio → Voices).' },
      { text: 'A cleaner chat: your messages and the agent’s in bubbles with times, each agent in its own colour, and one rounded box to write in.' },
      { text: 'Pop the chat out into its own window (the arrow in its header), keep it on top, and put it back in the app when you’re done. It still knows what’s open in IV Studio.' },
      { text: 'Activity: a tab in the chat that lists everything agents did in IV Studio (the chat, Dashboard ideas, and Claude Desktop, ChatGPT or any agent using IV Studio from outside), with links to what they made and Undo for changes to an edit.' },
      { text: 'The chat knows more about what you’re looking at: the version you picked on a shot, the clip and playhead in the editor, the item open in the Library, how Create is set up, what’s rendering, and the last render that failed.' },
      { text: 'See how full the agent’s working memory is, and this chat’s usage, in the chat’s header. You’ll see a note when it summarizes earlier messages to make room.' },
      { text: 'Create → Image: a model that isn’t set up opens what it needs, with one button that downloads it. Flux.2 Klein, Flux 3 Klein, Krea 2, Moss and Qwen Image 2.1 can now be downloaded from IV Studio.' },
      { text: 'Setup: each optional tool says what it does and where to find it, and lists its files. The Needs you / Everything bar stays at the top as you scroll. A Hugging Face login for gated models (Flux, the LTX effects) can be saved right there, for this PC and the cloud.' },
      { text: 'Fixed: Z-Image Turbo installed from Setup now works in Create → Image and Projects (they were looking for a different text encoder file).' }
    ]
  },
  {
    version: '1.1.2',
    items: [
      { text: 'The portable Windows copy now updates itself like the installed one: a new version downloads in the background and Update to … restarts into it, keeping your data folder. (From 1.1.1 or older, unzip 1.1.2 over the folder once.)' },
      { text: 'Fixed: an update download could stop just short of the end and never finish.' }
    ]
  },
  {
    version: '1.1.1',
    items: [
      { text: 'Continue from this: every finished version can start a new Continue shot that carries it on, with the same character, LoRAs and shape.' },
      { text: 'Continue shots made in Create now hunt 1 to 3 takes and finish like any shot: the picked take is refined at full size and joined to the source, so the final is the whole continued video.' },
      { text: 'Use the last frame: save a finished version’s final frame as a picture in the Library, then start a new shot from it or change it in Create → Image.' },
      { text: 'Sequences’ character list shows only characters with a LoRA, and says which reference-pack characters it can’t use.' }
    ]
  },
  {
    version: '1.1.0',
    items: [
      { text: 'The rules for MiniMax H3: before your first H3 render, IV Studio shows them in plain words and asks you to agree to its terms once. Read them again, or report misuse, in Settings › About.' },
      { text: 'Chat with your own Claude or ChatGPT: the Chat button in the title bar. It can use everything IV Studio does and knows which page you’re on. Before anything that deletes, costs money, installs or changes a setting, it asks you first.' },
      { text: 'Ask it from anywhere: Ask … to fix it on a failed render, to pick the best take on a shot, or about a picture in the Library. Drop pictures, videos, sound or a script into the chat.' },
      { text: 'Show me where: ask where something is, and IV Studio goes there and lights it up.' },
      { text: 'Edit by talking: on an edit, press Ask … and say “tighten the middle” or “put captions on” (captions are new). Every change can be undone from the chat.' },
      { text: 'Recipes: say “save this as a recipe” and it becomes a button on the Dashboard that does it again.' },
      { text: 'Overnight batches: up to 12 variations of an idea render while you’re away, and a report with the best takes is waiting in the chat.' },
      { text: 'A short film in one conversation: Make one with … on Projects takes an idea to a rough cut, stopping for your OK at each step.' },
      { text: 'A spending limit for the chat in Settings → Agents, off unless you turn it on. Seedance works from the chat too.' },
      { text: 'Let Claude or ChatGPT make a Dashboard idea for you, and install either one from Check my PC or Settings → Agents.' },
      { text: 'MiniMax H3 Image in Create → Image: big 4, 8 or 16 MP pictures that follow long descriptions. It needs ComfyUI 0.45 or newer and a 22 GB download.' },
      { text: 'Nearly everything now runs on your own RunPod or Modal: pictures, effects, music, sounds, voices, Replace and more. The models it needs download the first time, after you agree.' },
      { text: 'Want IV Studio to run the cloud for you? Join the cloud beta on the Cloud page or in Settings → Privacy.' },
      { text: 'A new look: tall animated banners on every page and an Audio front page. Nothing flashes, and every page fits smaller windows. Banner searches have a Search button.' },
      { text: 'Settings → Setup is tidier, with Restart ComfyUI in one click.' },
      { text: 'Start from an example: Create now offers six ready-made shots that fill in a working prompt, and the welcome wizard’s “Make your first shot” opens the first one ready to hunt.' },
      { text: 'A failed render now says what went wrong in plain words (out of memory, a missing model or node pack, a full drive, credits) with a button for the fix. ComfyUI’s own message is still there under Details.' },
      { text: 'Hunt and Finish say how long they will take on your machine, worked out from your own earlier renders, and what a cloud render will cost.' },
      { text: 'The editor can add a “Made with IV Studio” end card to an export (Edit settings → End card). It is off unless you turn it on.' },
      { text: 'Settings → Privacy: IV Studio sends nothing about how you use it unless you turn on “Help improve IV Studio”, which counts only opens and renders, never prompts, pictures or files.' },
      { text: 'Effects on any clip in the editor (right-click → Effects…): dubbing into any language with new lip movement, clean plates, day to night, water, SDR to HDR, background removal and smooth or slow motion.' },
      { text: 'Workflows → Effects turns a photo into an effect clip, a transformation or a transition. Audio → Sounds makes sound effects, ambiences and loops, ready for A2.' },
      { text: 'Picture tools in Create → Image: inpaint by painting over a part, relight, remove the background, upscale 2× or 4×, and depth or normal maps.' },
      { text: 'LoRAs for every model, not just H3: pick MiniMax H3, LTX-2.5, Wan 2.1, Flux 3 Klein, Flux.2 Klein, Krea 2, Qwen Image 2.1, Z-Image, SDXL or Moss, find its LoRAs on Civitai and use them in that model’s tray.' },
      { text: 'Closing and reopening IV Studio while ComfyUI starts no longer starts a second ComfyUI.' },
      { text: 'Film craft in Projects: coverage plans for a scene (dialogue, entrance, parallel action and more), a continuity check like a script supervisor’s, a Lookbook from any film or cinematographer, and a shot list as a document or CSV.' },
      { text: 'Cinematography and prompt tools in Create and on every film shot: 165 setups (film stocks, lenses, light, camera rigs, moods), a director’s note, Tighten, Enrich, a new angle and 3 variants, with earlier versions kept.' },
      { text: 'Projects writes the script and plans the storyboard with your chosen prompt writer, Claude and ChatGPT included.' },
      { text: 'A new prompt writer: OpenAI-compatible. Point it at llama.cpp, llama-swap, vLLM, LM Studio, LiteLLM, OpenAI or any server with the OpenAI API, with an optional key and extra headers (Settings → Prompt writer).' },
      { text: 'Fixed: a switch (like Music’s Instrumental) could scroll the whole window, pushing the title bar off screen. Sequences with a voice no longer send the prompt’s section names twice.' },
      { text: 'Seedance 2.5 in Create: a model switch beside MiniMax H3, on your Comfy.org credits. Cheap 480p drafts or 720p and 1080p takes, 4 to 30 seconds; the price shows first and you confirm before anything is charged.' },
      { text: 'Your Comfy account in Settings and the title bar, with every paid partner model priced before it runs.' },
      { text: 'Free finishes for Seedance takes on your own graphics card (SeedVR2, DLSS 5, or an H3 redraw), and a strength for each upscaler.' },
      { text: 'Speed presets (Quality, Balanced, Fast, Low memory) so smaller cards render too. Check my PC picks one for you.' },
      { text: 'Compare up to four versions in sync: side by side, as a wipe or in a grid, zoomed on the same spot.' },
      { text: 'The Library shows how each render was made: model, size, seed, finish, render time, cost and the prompt.' },
      { text: 'Simple words for people new to AI video, and Get ComfyUI for me when there isn’t one yet.' },
      { text: 'Mac copies now install their own updates, like Windows and Linux.' },
      { text: 'Character training moves to the newest trainer, and RunPod training starts from its own template. Settings → About → Credits lists everything IV Studio is built on.' },
      { text: 'Takes that cut away: when a one-shot take cuts to a close-up nobody asked for, the take card says when, it scores lower, and you can keep the part before or after the cut. In First / last frame mode, each take says whether it really opens and ends on your pictures.' },
      { text: 'The prompt checker warns about “no …” wording: H3 has no negative prompt, so “no photographs” can put photographs on the wall. It suggests what to write instead.' },
      { text: 'Premiere / Resolve in the editor: the timeline as files Premiere Pro, DaVinci Resolve and Final Cut open, with every clip copied beside them and zipped to send.' },
      { text: 'LoRAs → Recommended: a shelf of H3 LoRAs we’ve tried (camera moves, natural speech, motion repair, physics, first-person, 360° orbit, transformations), each with how to use it.' },
      { text: 'Turnaround sheets on Characters: five views of a character turning around, from their face picture.' },
      { text: 'Search the Library by what’s in a file: while nothing renders, your prompt writer looks at each video and picture, so “red car” finds one (Settings → Prompt writer turns it off).' },
      { text: 'Soft mouth: a reference video’s mouths are blurred first, so the new face doesn’t mouth its words (Create’s References mode and Replace).' },
      { text: 'Dailies after an overnight batch: a reel of every take with a card for each (seed and checks), and notes on what to look at first.' }
    ]
  },
  {
    version: '1.0.9',
    items: [
      { text: 'Shut down GPU on Modal works again: newer Modal tools asked “Are you sure?” with nobody there to answer, and the stop failed. Guided tours show their cards on every step.' }
    ]
  },
  {
    version: '1.0.8',
    items: [
      { text: 'Settings → Accessibility: bigger text, higher contrast text, reduce motion, clear focus outlines and underlined links. Secondary text is easier to read for everyone, too.' },
      { text: 'A ComfyUI address typed the way a browser takes it (localhost:8000) works now. Check my PC finds a ComfyUI running on another port, like the Desktop app’s 8000, and offers Use it, an address box and Check again.' },
      { text: 'Check my PC measures free space on the drive your ComfyUI keeps its models on, not always C:.' },
      { text: 'Choose where finished videos go, on any drive: Settings → Folders → Finished videos, or in Check my PC.' },
      { text: 'Live step pictures need H3’s small preview model, now a one-click download in Settings → Setup. Without it, the live panel says so instead of promising a picture.' }
    ]
  },
  {
    version: '1.0.7',
    items: [
      { text: 'Show details during a cloud setup no longer turns the window blank. The setup itself always kept going; now the window does too.' },
      { text: 'If a page ever hits an error, IV Studio says so with a Reload button instead of showing an empty window. Renders, downloads and setups carry on either way.' }
    ]
  },
  {
    version: '1.0.6',
    items: [
      { text: 'Cloud setup shows how it’s going: each step with a check or its own progress bar, the time so far and about how long is left, instead of a scrolling log (that’s under Show details).' },
      { text: 'You don’t have to watch it: leave the page or use the rest of IV Studio. A pill in the top bar shows the progress, and IV Studio tells you when the cloud is ready (with a notification if it’s in the background).' },
      { text: 'Setting up Modal on a PC without ComfyUI no longer stops at the last step.' }
    ]
  },
  {
    version: '1.0.5',
    items: [
      { text: 'IV Studio keeps its copy of Modal’s client up to date: when a release needs a newer one, it updates itself before your next cloud setup, render or training on Modal (about a minute, sign-in kept). The Cloud page says when one is due, with Update now.' }
    ]
  },
  {
    version: '1.0.4',
    items: [
      { text: 'Cloud setup on a new Modal account works: Modal gives new accounts a newer image builder that IV Studio’s Modal client can’t use yet, so IV Studio now asks for the one its cloud is built and tested with (2025.06).' }
    ]
  },
  {
    version: '1.0.3',
    items: [
      { text: 'Modal sign-in fixed: IV Studio only says you’re signed in when Modal accepts the login (before, it could show a workspace called “default” with no login, and setup then stalled). While Modal’s page is open there’s a link to it, for when no browser opened, and Cancel.' },
      { text: 'Sign out of Modal on the Cloud page or in the cloud setup, to sign in again or with another account.' },
      { text: 'If the window’s page or graphics stop working, IV Studio reloads the window instead of leaving it blank.' }
    ]
  },
  {
    version: '1.0.2',
    items: [
      { text: 'Remix a song: on Music, pick a song or one of yours, describe a new style and choose how far to take it (Subtle, Remix or Reimagine, or the slider). ACE-Step redraws it in seconds, reading its tempo and key for you. Works best on instrumentals.' },
      { text: 'Sequences take LoRAs: add up to four in Look and size and every shot uses them, in one take, retakes and shot by shot.' },
      { text: 'Edit and run again on a sequence’s shot now opens that shot in its sequence, so the new render stays part of it. Renders that came loose before can be put back with Use as shot N.' },
      { text: 'Move IV Studio’s data folder to another drive in Settings → Data folder. There’s also a portable Windows zip that keeps everything in a folder beside IV Studio.exe.' },
      { text: 'Rebuild, a new workflow: bring a video you made and IV Studio reads it shot by shot. Your agent (Claude or ChatGPT) plans how each shot is remade, you approve the plan and the frames, H3 renders the new shots, and a first cut lands in Edit.' },
      { text: 'Every workflow now says what it needs, on its card and on its page.' }
    ]
  },
  {
    version: '1.0.1',
    items: [
      { text: 'A ComfyUI that is busy loading a model or rendering is no longer taken for one that isn’t running: Setup says it’s busy, checks again by itself, and never offers to start a second ComfyUI.' },
      { text: 'Install missing node packs only asks you to start ComfyUI when it really isn’t running. If ComfyUI answers on another port (the ComfyUI Desktop app uses 8000), Setup offers a button to use that address.' }
    ]
  },
  {
    version: '1.0.0',
    items: [
      { text: 'IV Studio 1.0. Every page has a How it works button that walks you through its real controls, and a full tour shows the whole app in two minutes (Settings, About takes it again).' },
      { text: 'Check my PC reads your graphics card, memory and drives and sets IV Studio up to suit them, and a guided cloud setup connects RunPod, Modal or Comfy Cloud.' },
      { text: 'Create, Settings, Characters and the Workflows tools are redesigned as clear numbered steps; Sizzle, Reel, Sequences, Shinobi and Replace open on animated stages.' },
      { text: 'Shots, Projects and the Library group your work by day, filter by when, kind, who and shape, and open quickly however much you have.' },
      { text: 'Train a character free on your own graphics card, or on RunPod or Modal, with presets, a spending cap, Train more and likeness scoring. Or make a RefMod character from a few pictures in seconds.' },
      { text: 'Pick the sampler and scheduler for a shot, and keep a resizable live preview of any render over every page, including the ones your AI agent starts.' }
    ]
  },
  {
    version: '0.3.4',
    items: [
      { text: 'Each Workflows tool (Sequences, Sizzle, Reel, Shinobi and Replace) has its own picture on its card, drawn in the style of IV Studio’s page banners.' }
    ]
  },
  {
    version: '0.3.3',
    items: [
      { text: 'Settings → Setup → Updates keeps ComfyUI up to date: Check for updates, then Update everything updates ComfyUI, every custom node pack and ComfyUI-Manager, saving a snapshot first and restarting ComfyUI after. Undo last update puts it all back.' },
      { text: 'On ComfyUI 0.44 or newer, finishes use ComfyUI’s own H3 latent upscaler: the same model and size, faster, without the memory spikes.' }
    ]
  },
  {
    version: '0.3.2',
    items: [
      { text: 'IV Studio runs on a Mac (Apple Silicon and Intel). A Mac has no NVIDIA card for MiniMax H3, so shots render on your RunPod or Modal account, or on Comfy Cloud: the Dashboard points you to the Cloud page.' }
    ]
  },
  {
    version: '0.3.1',
    items: [
      { text: 'Create → Image makes pictures with SDXL (and any SDXL fine-tune) and with MiniMax H3: a still in the look of your shots, starring your H3 characters.' },
      { text: 'Comfy Cloud is a third cloud choice: paste a Comfy API key, and the Cloud page checks what IV Studio can do there.' },
      { text: 'Free in the title bar clears the GPU and RAM now: ComfyUI’s models, the voice engine and the writer’s model.' }
    ]
  },
  {
    version: '0.3.0',
    items: [
      { text: 'Replace has a new engine: swap people into any video, or change the scene in plain words (snow, night, something removed). IV Studio paints a frame of each shot for you to check, writes the prompt and keeps the motion and sound.' },
      { text: 'In the editor, right-click a clip → Remake this clip.' }
    ]
  },
  {
    version: '0.2.11',
    items: [
      { text: 'Settings → Setup installs every node pack IV Studio uses into your ComfyUI with one click, at the versions it’s tested with. Restart ComfyUI afterwards.' },
      { text: 'Setup and renders accept other versions of the H3 models, like the ones ComfyUI’s own H3 templates download, so you don’t download them twice.' }
    ]
  },
  {
    version: '0.2.10',
    items: [{ text: 'Use Ollama from another container or PC: Settings → Prompt writer → Ollama address (or OLLAMA_HOST).' }]
  },
  {
    version: '0.2.9',
    items: [{ text: 'Learn opens the IV Studio guide, a step-by-step PDF with every button pointed out. Each page’s ? has it too. Videos are coming soon.' }]
  },
  {
    version: '0.2.8',
    items: [
      { text: 'IV Studio runs on Linux too: an AppImage that updates itself, and it starts your ComfyUI from its .sh script or main.py.' },
      { text: 'On Linux, Settings → Agents gives Claude or ChatGPT a command that works from the AppImage.' }
    ]
  },
  {
    version: '0.2.7',
    items: [
      { text: 'References mode keeps the place from your idea from the very first shot: Write it for me no longer opens on the background of your picture.' },
      { text: 'Short films: the people and places in a script you type show up on Cast and places straight away.' },
      { text: 'The Library names every version of a shot apart: each run, each final and each enhanced copy.' },
      { text: 'The writer on this PC no longer stalls on a runaway answer, and the prompt checker raises fewer false alarms.' }
    ]
  },
  {
    version: '0.2.6',
    items: [
      { text: 'References mode makes a new scene: the person from your picture, the place from your idea, instead of the picture’s own background.' },
      { text: 'The Cloud page lists RunPod first.' }
    ]
  },
  {
    version: '0.2.5',
    items: [{ text: 'IV Studio starts your ComfyUI: when it opens, or with Start ComfyUI in the title bar. Pick your ComfyUI folder and start file in Settings.' }]
  },
  {
    version: '0.2.4',
    items: [{ text: 'Render in the cloud on your own RunPod account too: pick a GPU at RunPod’s live price, and it shuts itself off when idle.' }]
  },
  {
    version: '0.2.3',
    items: [
      { text: 'Projects: a short film from an idea in six steps, with a storyboard, an animatic and every shot filmed for you.' },
      { text: 'Made-up people in a film keep one face: drawn, or your own picture (Use a picture). Someone who never speaks, like a dog, can be added too.' },
      { text: 'More angles of a place keep every shot in the same room.' },
      { text: 'One-take shots carry straight on from the shot before.' },
      { text: 'Write it for me can use Claude or ChatGPT, follows MiniMax’s own guide, and looks at your references.' },
      { text: 'Stage a shot on a board; arcs film from a previs.' },
      { text: 'Takes are ranked, compared side by side and reviewed with one suggested fix.' },
      { text: 'Finish with DLSS 5 or SeedVR2; live previews while takes render.' },
      { text: 'Cut someone out of a shot, see-through everywhere else.' },
      { text: 'Reframe any shot or picture to 9:16, 1:1 or 16:9 without cropping.' },
      { text: 'Reel: pictures and a song, cut to the beat.' },
      { text: 'Exports come out at the loudness phones expect.' }
    ]
  }
]
// The version whose news hasn't been seen yet, or null.
export function unseenNews(version, seen) {
  const entry = NEWS.find((n) => n.version === version)
  return entry && seen !== version ? entry : null
}
