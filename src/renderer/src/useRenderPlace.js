import { useEffect, useState } from 'react'
import { renderPlace } from './renderPlace.js'

// The window's settings (where renders go), read again when the Cloud page switches between this PC and the cloud
// (iv:cloud-changed). Starts as this PC until the settings arrive.
export function useRenderSettings() {
  const [s, setS] = useState(null)
  useEffect(() => {
    let live = true
    const load = () =>
      window.ivstudio.settings.get().then(
        (v) => live && setS(v),
        () => {}
      )
    load()
    window.addEventListener('iv:cloud-changed', load)
    return () => {
      live = false
      window.removeEventListener('iv:cloud-changed', load)
    }
  }, [])
  return s
}

// renderPlace for the current settings (renderPlace.js)
export function useRenderPlace() {
  return renderPlace(useRenderSettings())
}
