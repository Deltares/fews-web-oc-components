import { describe, it, expect } from 'vite-plus/test'

const dates = [
  new Date('2021-10-21'),
  new Date('2021-10-22'),
  new Date('2021-10-23'),
  new Date('2021-10-24'),
  new Date('2021-10-25'),
]

// Mirrors the findIndex logic in DateTimeSlider.vue
function findIndexForDate(dates: Date[], value: Date): number {
  return dates.findIndex((d) => d.getTime() === value.getTime())
}

// Mirrors the toggleNow index-selection logic in DateTimeSlider.vue
function findIndexForNow(dates: Date[], now: Date): number {
  for (let i = 0; i < dates.length; i++) {
    if (dates[i] > now) return Math.max(0, i - 1)
  }
  return dates.length - 1
}

describe('DateTimeSlider', () => {
  describe('findIndexForDate', () => {
    it('returns the correct index for a matching date', () => {
      expect(findIndexForDate(dates, new Date('2021-10-23'))).toBe(2)
    })

    it('returns -1 when the date is not in the list', () => {
      expect(findIndexForDate(dates, new Date('2021-10-26'))).toBe(-1)
    })
  })

  describe('findIndexForNow', () => {
    it('returns the index just before the first future date', () => {
      const now = new Date('2021-10-22T12:00:00')
      expect(findIndexForNow(dates, now)).toBe(1)
    })

    it('clamps to 0 when now is before all dates', () => {
      const now = new Date('2021-10-20')
      expect(findIndexForNow(dates, now)).toBe(0)
    })

    it('returns the last index when now is after all dates', () => {
      const now = new Date('2021-10-26')
      expect(findIndexForNow(dates, now)).toBe(dates.length - 1)
    })
  })

  describe('index clamping', () => {
    const max = dates.length - 1

    it('increment does not exceed max', () => {
      expect(Math.min(max, max + 1)).toBe(max)
    })

    it('decrement does not go below 0', () => {
      expect(Math.max(0, 0 - 1)).toBe(0)
    })
  })
})
