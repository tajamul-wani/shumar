import { describe, expect, it } from 'vitest'
import { evaluateMicronutrients, fiberTarget } from './micronutrients.ts'
import { NO_MINERALS } from './nutrition.ts'
import type { Profile } from './targets.ts'

const male30: Profile = {
  sex: 'male',
  ageYears: 30,
  heightCm: 175,
  weightKg: 70,
  activity: 'moderate',
  goal: { kind: 'maintain' },
}

const female60: Profile = {
  sex: 'female',
  ageYears: 60,
  heightCm: 162,
  weightKg: 60,
  activity: 'light',
  goal: { kind: 'maintain' },
}

describe('fiberTarget', () => {
  it('uses 14 g per 1,000 kcal from IOM 2005 when calorie target is known', () => {
    expect(fiberTarget(2000)).toBe(28)
    expect(fiberTarget(1500)).toBe(21)
  })

  it('falls back to 25 g when no calorie target is set', () => {
    expect(fiberTarget(null)).toBe(25)
    expect(fiberTarget(undefined)).toBe(25)
  })
})

describe('evaluateMicronutrients', () => {
  it('uses age- and sex-specific RDAs and ULs from IOM/NASEM', () => {
    const maleStatus = evaluateMicronutrients({ sodiumMg: 1500 }, NO_MINERALS, male30)
    const maleIron = maleStatus.find((m) => m.nutrient === 'ironMg')
    const maleCalcium = maleStatus.find((m) => m.nutrient === 'calciumMg')
    expect(maleIron?.target).toBe(8)
    expect(maleIron?.upperLimit).toBe(45)
    expect(maleCalcium?.target).toBe(1000)
    expect(maleCalcium?.upperLimit).toBe(2500)

    const femaleStatus = evaluateMicronutrients({ sodiumMg: 1500 }, NO_MINERALS, female60)
    const femaleCalcium = femaleStatus.find((m) => m.nutrient === 'calciumMg')
    expect(femaleCalcium?.target).toBe(1200)
    expect(femaleCalcium?.upperLimit).toBe(2000)
  })

  it('flags nutrients exceeding their scientific upper limit with a warning', () => {
    const status = evaluateMicronutrients(
      { sodiumMg: 2500 },
      { ...NO_MINERALS, ironMg: 50, magnesiumMg: 500 },
      male30,
    )
    const sodium = status.find((m) => m.nutrient === 'sodiumMg')
    const iron = status.find((m) => m.nutrient === 'ironMg')
    const magnesium = status.find((m) => m.nutrient === 'magnesiumMg')

    expect(sodium?.exceedsLimit).toBe(true)
    expect(sodium?.warning).toContain('WHO 2012')
    expect(iron?.exceedsLimit).toBe(true)
    expect(iron?.warning).toContain('IOM 2001')
    // Magnesium has no food-based UL per IOM 1997
    expect(magnesium?.exceedsLimit).toBe(false)
    expect(magnesium?.warning).toBeNull()
  })
})
