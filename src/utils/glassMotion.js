const cleanups = new WeakMap()
const clamp = (value) => Math.max(-1, Math.min(1, value))

function spring() {
  return { position: 0, velocity: 0, target: 0 }
}

function advance(axis, seconds) {
  axis.velocity += (240 * (axis.target - axis.position) - 22 * axis.velocity) * seconds
  axis.position += axis.velocity * seconds
  if (Math.abs(axis.target - axis.position) > 0.002 || Math.abs(axis.velocity) > 0.03) return true
  axis.position = axis.target
  axis.velocity = 0
  return false
}

/** A small, bounded spring for glass controls. It schedules frames only while moving. */
export const vGlassMotion = {
  mounted(el) {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const x = spring()
    const y = spring()
    const press = spring()
    const axes = [x, y, press]
    let frame = 0
    let previousTime = 0

    function clearStyles() {
      for (const property of ['--glass-transform', '--highlight-x', '--highlight-y']) {
        el.style.removeProperty(property)
      }
    }

    function draw(time) {
      const seconds = previousTime ? Math.min(time - previousTime, 32) / 1000 : 1 / 60
      previousTime = time
      const moving = axes.map((axis) => advance(axis, seconds)).some(Boolean)

      if (!moving && axes.every((axis) => axis.position === 0)) {
        clearStyles()
      } else {
        const depth = clamp(press.position)
        el.style.setProperty('--highlight-x', `${50 + clamp(x.position) * 50}%`)
        el.style.setProperty('--highlight-y', `${50 + clamp(y.position) * 50}%`)
        el.style.setProperty('--glass-transform',
          `translate3d(${(x.position * 3.2).toFixed(3)}px, ${(y.position * 2.4 + depth * 1.7).toFixed(3)}px, 0) scale(${(1 - depth * 0.026).toFixed(4)})`)
      }

      frame = moving ? requestAnimationFrame(draw) : 0
      if (!frame) previousTime = 0
    }

    function start() {
      if (!frame && !reducedMotion.matches) frame = requestAnimationFrame(draw)
    }

    function follow(event) {
      if (reducedMotion.matches || event.pointerType === 'touch' || el.matches(':disabled')) return
      const bounds = el.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      x.target = clamp((event.clientX - bounds.left) / bounds.width * 2 - 1)
      y.target = clamp((event.clientY - bounds.top) / bounds.height * 2 - 1)
      start()
    }

    function release() {
      press.target = 0
      start()
    }

    function returnToRest() {
      x.target = 0
      y.target = 0
      release()
    }

    function reset() {
      cancelAnimationFrame(frame)
      frame = 0
      previousTime = 0
      for (const axis of axes) Object.assign(axis, spring())
      clearStyles()
    }

    const handlers = {
      pointerenter: follow,
      pointermove: follow,
      pointerleave: returnToRest,
      pointerdown: (event) => {
        if (event.button !== 0 || reducedMotion.matches || el.matches(':disabled')) return
        press.target = 1
        start()
      },
      pointerup: release,
      pointercancel: returnToRest,
      dragstart: returnToRest,
      dragend: returnToRest,
    }

    for (const [event, handler] of Object.entries(handlers)) el.addEventListener(event, handler, { passive: true })
    reducedMotion.addEventListener('change', reset)
    cleanups.set(el, () => {
      reset()
      for (const [event, handler] of Object.entries(handlers)) el.removeEventListener(event, handler)
      reducedMotion.removeEventListener('change', reset)
    })
  },
  unmounted(el) {
    cleanups.get(el)?.()
    cleanups.delete(el)
  },
}
