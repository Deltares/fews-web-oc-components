import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, nextTick, ref } from 'vue'
import { useRefreshCoordinator } from './index.js'

const visibilityState = ref<DocumentVisibilityState>('visible')

vi.mock('@vueuse/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@vueuse/core')>()
  return {
    ...actual,
    useDocumentVisibility: () => visibilityState,
  }
})

function createCoordinator(
  callback: () => void | Promise<void>,
  options: Parameters<typeof useRefreshCoordinator>[1],
) {
  const scope = effectScope()
  const coordinator = scope.run(() => useRefreshCoordinator(callback, options))!
  return { coordinator, scope }
}

async function flushPromises(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

afterEach(() => {
  visibilityState.value = 'visible'
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useRefreshCoordinator', () => {
  it('calls the callback immediately when requested', async () => {
    const callback = vi.fn<() => void>()
    const { coordinator, scope } = createCoordinator(callback, {
      policies: [],
      immediateCallback: true,
    })

    expect(callback).toHaveBeenCalledOnce()
    await flushPromises()
    expect(coordinator.lastRefreshAt.value).toBeInstanceOf(Date)
    expect(coordinator.lastTriggerPolicy.value).toBe('manual')

    scope.stop()
  })

  it('refreshes when the system tick changes to a new date', async () => {
    const systemTick = ref<Date>()
    const callback = vi.fn<() => void>()
    const { scope } = createCoordinator(callback, {
      policies: ['onSystemTick'],
      systemTick,
    })

    systemTick.value = new Date('2024-01-01T00:00:00Z')
    await nextTick()
    await flushPromises()
    expect(callback).toHaveBeenCalledOnce()

    systemTick.value = new Date('2024-01-01T00:00:00Z')
    await nextTick()
    expect(callback).toHaveBeenCalledOnce()

    systemTick.value = new Date('2024-01-01T00:01:00Z')
    await nextTick()
    await flushPromises()
    expect(callback).toHaveBeenCalledTimes(2)
    scope.stop()
  })

  it('ignores triggers while paused or disabled', async () => {
    const enabled = ref(true)
    const callback = vi.fn<() => void>()
    const { coordinator, scope } = createCoordinator(callback, {
      policies: [],
      enabled,
    })

    coordinator.pause()
    coordinator.trigger()
    await flushPromises()
    expect(callback).not.toHaveBeenCalled()
    expect(coordinator.isActive.value).toBe(false)

    coordinator.resume()
    enabled.value = false
    coordinator.trigger()
    await flushPromises()
    expect(callback).not.toHaveBeenCalled()
    expect(coordinator.isActive.value).toBe(true)

    scope.stop()
  })

  it('coalesces triggers during a running callback into one refresh', async () => {
    let resolveFirst!: () => void
    const callback = vi.fn<() => Promise<void> | undefined>(() => {
      if (callback.mock.calls.length === 1) {
        return new Promise<void>((resolve) => {
          resolveFirst = resolve
        })
      }
    })
    const { coordinator, scope } = createCoordinator(callback, { policies: [] })

    coordinator.trigger('manual')
    coordinator.trigger('manual')
    coordinator.trigger('manual')
    expect(callback).toHaveBeenCalledOnce()

    resolveFirst()
    await flushPromises()
    expect(callback).toHaveBeenCalledTimes(2)

    scope.stop()
  })

  it('uses the most recent policy for the coalesced refresh', async () => {
    let resolveFirst!: () => void
    const callback = vi.fn<() => Promise<void> | undefined>(() => {
      if (callback.mock.calls.length === 1) {
        return new Promise<void>((resolve) => {
          resolveFirst = resolve
        })
      }
    })
    const { coordinator, scope } = createCoordinator(callback, {
      policies: ['onSystemTick'],
      systemTick: ref<Date>(),
    })

    coordinator.trigger('manual')
    coordinator.trigger('onSystemTick')
    resolveFirst()
    await flushPromises()

    expect(callback).toHaveBeenCalledTimes(2)
    expect(coordinator.lastTriggerPolicy.value).toBe('onSystemTick')
    scope.stop()
  })

  it('pauses and resumes its interval with the active state', async () => {
    vi.useFakeTimers()
    const callback = vi.fn<() => void>()
    const { coordinator, scope } = createCoordinator(callback, {
      policies: ['onInterval'],
      intervalMs: 100,
    })

    coordinator.resume()
    await vi.advanceTimersByTimeAsync(100)
    expect(callback).toHaveBeenCalledOnce()

    coordinator.pause()
    await vi.advanceTimersByTimeAsync(300)
    expect(callback).toHaveBeenCalledOnce()

    coordinator.resume()
    await vi.advanceTimersByTimeAsync(100)
    expect(callback).toHaveBeenCalledTimes(2)

    scope.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('handles a rejected callback during immediateCallback without updating refresh metadata', async () => {
    const callback = vi.fn<() => Promise<void>>(() => Promise.reject(new Error('immediate failed')))
    const { coordinator, scope } = createCoordinator(callback, {
      policies: [],
      immediateCallback: true,
    })

    await flushPromises()

    expect(callback).toHaveBeenCalledOnce()
    expect(coordinator.lastRefreshAt.value).toBeUndefined()
    expect(coordinator.lastTriggerPolicy.value).toBeUndefined()

    scope.stop()
  })

  it('handles a rejected callback during trigger() without overwriting previous refresh metadata', async () => {
    let shouldReject = false
    const callback = vi.fn<() => Promise<void>>(() =>
      shouldReject ? Promise.reject(new Error('trigger failed')) : Promise.resolve(),
    )
    const { coordinator, scope } = createCoordinator(callback, { policies: [] })

    coordinator.trigger('manual')
    await flushPromises()

    const firstRefreshAt = coordinator.lastRefreshAt.value
    expect(firstRefreshAt).toBeInstanceOf(Date)
    expect(coordinator.lastTriggerPolicy.value).toBe('manual')

    shouldReject = true
    coordinator.trigger('onSystemTick')
    await flushPromises()

    expect(callback).toHaveBeenCalledTimes(2)
    expect(coordinator.lastRefreshAt.value).toBe(firstRefreshAt)
    expect(coordinator.lastTriggerPolicy.value).toBe('manual')

    shouldReject = false
    coordinator.trigger('onInterval')
    await flushPromises()

    expect(callback).toHaveBeenCalledTimes(3)
    expect(coordinator.lastTriggerPolicy.value).toBe('onInterval')

    scope.stop()
  })

  it('handles rejected callbacks triggered by onInterval and recovers on subsequent ticks', async () => {
    vi.useFakeTimers()
    let attempt = 0
    const callback = vi.fn<() => Promise<void>>(() => {
      attempt++
      if (attempt === 1) {
        return Promise.reject(new Error('interval failed'))
      }
      return Promise.resolve()
    })
    const { coordinator, scope } = createCoordinator(callback, {
      policies: ['onInterval'],
      intervalMs: 100,
    })

    coordinator.resume()
    await vi.advanceTimersByTimeAsync(100)
    await flushPromises()

    expect(callback).toHaveBeenCalledOnce()
    expect(coordinator.lastRefreshAt.value).toBeUndefined()
    expect(coordinator.lastTriggerPolicy.value).toBeUndefined()

    await vi.advanceTimersByTimeAsync(100)
    await flushPromises()

    expect(callback).toHaveBeenCalledTimes(2)
    expect(coordinator.lastRefreshAt.value).toBeInstanceOf(Date)
    expect(coordinator.lastTriggerPolicy.value).toBe('onInterval')

    scope.stop()
  })

  it('handles rejected callbacks triggered by onSystemTick', async () => {
    const systemTick = ref<Date>()
    let attempt = 0
    const callback = vi.fn<() => Promise<void>>(() => {
      attempt++
      if (attempt === 1) {
        return Promise.reject(new Error('tick failed'))
      }
      return Promise.resolve()
    })
    const { coordinator, scope } = createCoordinator(callback, {
      policies: ['onSystemTick'],
      systemTick,
    })

    systemTick.value = new Date('2024-01-01T00:00:00Z')
    await nextTick()
    await flushPromises()

    expect(callback).toHaveBeenCalledOnce()
    expect(coordinator.lastRefreshAt.value).toBeUndefined()
    expect(coordinator.lastTriggerPolicy.value).toBeUndefined()

    systemTick.value = new Date('2024-01-01T00:01:00Z')
    await nextTick()
    await flushPromises()

    expect(callback).toHaveBeenCalledTimes(2)
    expect(coordinator.lastRefreshAt.value).toBeInstanceOf(Date)
    expect(coordinator.lastTriggerPolicy.value).toBe('onSystemTick')

    scope.stop()
  })

  it('handles rejected callbacks triggered by onVisibilityResume and recovers on subsequent resumes', async () => {
    visibilityState.value = 'hidden'
    let attempt = 0
    const callback = vi.fn<() => Promise<void>>(() => {
      attempt++
      if (attempt === 1) {
        return Promise.reject(new Error('visibility resume failed'))
      }
      return Promise.resolve()
    })
    const { coordinator, scope } = createCoordinator(callback, {
      policies: ['onVisibilityResume'],
    })

    visibilityState.value = 'visible'
    await nextTick()
    await flushPromises()

    expect(callback).toHaveBeenCalledOnce()
    expect(coordinator.lastRefreshAt.value).toBeUndefined()
    expect(coordinator.lastTriggerPolicy.value).toBeUndefined()

    visibilityState.value = 'hidden'
    await nextTick()
    visibilityState.value = 'visible'
    await nextTick()
    await flushPromises()

    expect(callback).toHaveBeenCalledTimes(2)
    expect(coordinator.lastRefreshAt.value).toBeInstanceOf(Date)
    expect(coordinator.lastTriggerPolicy.value).toBe('onVisibilityResume')

    scope.stop()
  })

  it('runs a queued pending retry after a rejection and handles a rejecting retry', async () => {
    let rejectFirst!: (reason?: unknown) => void
    let rejectThird!: (reason?: unknown) => void
    const callback = vi.fn<() => Promise<void>>(() => {
      const callNumber = callback.mock.calls.length
      if (callNumber === 1) {
        return new Promise<void>((_, reject) => {
          rejectFirst = reject
        })
      }
      if (callNumber === 2) {
        return Promise.resolve()
      }
      if (callNumber === 3) {
        return new Promise<void>((_, reject) => {
          rejectThird = reject
        })
      }
      return Promise.reject(new Error('queued retry failed'))
    })
    const { coordinator, scope } = createCoordinator(callback, { policies: [] })

    coordinator.trigger('manual')
    coordinator.trigger('onSystemTick')
    expect(callback).toHaveBeenCalledOnce()

    rejectFirst(new Error('first failed'))
    await flushPromises()

    expect(callback).toHaveBeenCalledTimes(2)
    const refreshAtAfterRetry = coordinator.lastRefreshAt.value
    expect(refreshAtAfterRetry).toBeInstanceOf(Date)
    expect(coordinator.lastTriggerPolicy.value).toBe('onSystemTick')

    coordinator.trigger('manual')
    coordinator.trigger('onInterval')
    expect(callback).toHaveBeenCalledTimes(3)

    rejectThird(new Error('third failed'))
    await flushPromises()

    expect(callback).toHaveBeenCalledTimes(4)
    expect(coordinator.lastRefreshAt.value).toBe(refreshAtAfterRetry)
    expect(coordinator.lastTriggerPolicy.value).toBe('onSystemTick')

    scope.stop()
  })
})
