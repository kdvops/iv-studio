// A stand-in nvidia-smi for test/gpu-meter.mjs: prints SMI_STANDIN_OUT, or fails with SMI_STANDIN_FAIL.
if (process.env.SMI_STANDIN_FAIL) {
  console.error('NVIDIA-SMI has failed because it couldn\'t communicate with the NVIDIA driver.')
  process.exit(9)
}
if (!process.argv.includes('--format=csv,noheader,nounits')) process.exit(2)
process.stdout.write(process.env.SMI_STANDIN_OUT || '')
