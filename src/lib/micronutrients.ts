import type { Minerals, Nutrients } from './nutrition.ts'
import type { Profile } from './targets.ts'

/**
 * Dietary fiber and micronutrient reference intakes and Tolerable Upper Intake Levels (ULs)
 * for adults (18+), backed by published National Academies / IOM Dietary Reference Intakes
 * and WHO guidelines.
 */

export type MicronutrientKey =
  | 'sodiumMg'
  | 'calciumMg'
  | 'magnesiumMg'
  | 'vitaminDMcg'
  | 'ironMg'
  | 'potassiumMg'
  | 'zincMg'
  | 'vitaminB12Mcg'
  | 'vitaminCMg'
  | 'vitaminAMcg'
  | 'folateMcg'

export interface MicronutrientMeta {
  nutrient: MicronutrientKey
  label: string
  unit: 'mg' | 'mcg'
  decimals: 0 | 1
}

export const MICRONUTRIENT_LIST: readonly MicronutrientMeta[] = [
  { nutrient: 'sodiumMg', label: 'Sodium', unit: 'mg', decimals: 0 },
  { nutrient: 'potassiumMg', label: 'Potassium', unit: 'mg', decimals: 0 },
  { nutrient: 'calciumMg', label: 'Calcium', unit: 'mg', decimals: 0 },
  { nutrient: 'magnesiumMg', label: 'Magnesium', unit: 'mg', decimals: 0 },
  { nutrient: 'ironMg', label: 'Iron', unit: 'mg', decimals: 1 },
  { nutrient: 'zincMg', label: 'Zinc', unit: 'mg', decimals: 1 },
  { nutrient: 'vitaminCMg', label: 'Vitamin C', unit: 'mg', decimals: 0 },
  { nutrient: 'vitaminDMcg', label: 'Vitamin D', unit: 'mcg', decimals: 1 },
  { nutrient: 'vitaminAMcg', label: 'Vitamin A', unit: 'mcg', decimals: 0 },
  { nutrient: 'vitaminB12Mcg', label: 'Vitamin B12', unit: 'mcg', decimals: 1 },
  { nutrient: 'folateMcg', label: 'Folate', unit: 'mcg', decimals: 0 },
] as const

export interface MicronutrientStatus {
  nutrient: MicronutrientKey
  label: string
  unit: 'mg' | 'mcg'
  decimals: 0 | 1
  /** Amount eaten, or null when no food logged listed this nutrient. */
  amount: number | null
  /** Recommended daily intake (RDA/AI) or daily limit (Sodium), null if profile not set. */
  target: number | null
  /** True for Sodium where the target is an upper cap rather than a minimum goal. */
  isLimit?: boolean
  /** Tolerable Upper Intake Level (UL) or WHO cap; null when no food-based UL exists. */
  upperLimit: number | null
  /** True when amount exceeds upperLimit. */
  exceedsLimit: boolean
  /** Plain-language warning referencing the guideline when exceedsLimit is true. */
  warning: string | null
}

/**
 * Recommended daily dietary fiber in grams.
 * - IOM 2005 ("Dietary Reference Intakes for Energy, Carbohydrate, Fiber, Fat, Fatty Acids,
 *   Cholesterol, Protein, and Amino Acids"): 14 g per 1,000 kcal of total energy intake.
 * - Fallback when no calorie target is set: 25 g/day (WHO 2023 "Carbohydrate intake for adults
 *   and children", minimum 25 g/day of naturally occurring dietary fiber).
 */
export function fiberTarget(kcalTarget?: number | null): number {
  if (kcalTarget && kcalTarget > 0) return Math.round((14 * kcalTarget) / 1000)
  return 25
}

interface ReferenceRange {
  target: number | null
  isLimit?: boolean
  upperLimit: number | null
  warningText: (ul: number) => string
}

function referenceFor(key: MicronutrientKey, profile: Profile | null): ReferenceRange {
  const sex = profile?.sex
  const age = profile?.ageYears

  switch (key) {
    case 'sodiumMg':
      // WHO 2012 ("Guideline: Sodium intake for adults and children"): < 2,000 mg/day.
      return {
        target: 2000,
        isLimit: true,
        upperLimit: 2000,
        warningText: () => 'Above 2,000 mg daily limit (WHO 2012)',
      }
    case 'calciumMg': {
      // IOM 2011 ("Dietary Reference Intakes for Calcium and Vitamin D")
      const rda =
        sex && age !== undefined ? ((sex === 'female' && age >= 51) || age >= 71 ? 1200 : 1000) : null
      const ul = age !== undefined && age >= 51 ? 2000 : 2500
      return {
        target: rda,
        upperLimit: ul,
        warningText: (limit) => `Above ${limit.toLocaleString('en-IN')} mg upper limit (IOM 2011)`,
      }
    }
    case 'magnesiumMg': {
      // IOM 1997 ("Dietary Reference Intakes for Calcium, Phosphorus, Magnesium, Vitamin D, and Fluoride"):
      // UL of 350 mg applies to supplemental magnesium only; no UL for magnesium from food.
      const rda =
        sex && age !== undefined ? (sex === 'male' ? (age <= 30 ? 400 : 420) : age <= 30 ? 310 : 320) : null
      return { target: rda, upperLimit: null, warningText: () => '' }
    }
    case 'vitaminDMcg': {
      // IOM 2011: RDA 15 mcg (19-70y), 20 mcg (71+y); UL 100 mcg (4,000 IU).
      const rda = age !== undefined ? (age >= 71 ? 20 : 15) : null
      return {
        target: rda,
        upperLimit: 100,
        warningText: () => 'Above 100 mcg upper limit (IOM 2011)',
      }
    }
    case 'ironMg': {
      // IOM 2001 ("Dietary Reference Intakes for ... Iron, ... and Zinc"):
      // Male 19+: 8 mg; Female 19-50: 18 mg; Female 51+: 8 mg. UL: 45 mg.
      const rda = sex && age !== undefined ? (sex === 'female' && age <= 50 ? 18 : 8) : null
      return {
        target: rda,
        upperLimit: 45,
        warningText: () => 'Above 45 mg upper limit (IOM 2001)',
      }
    }
    case 'potassiumMg': {
      // NASEM 2019 ("Dietary Reference Intakes for Sodium and Potassium"):
      // AI: Male 3,400 mg, Female 2,600 mg. No UL established for healthy adults from food.
      const ai = sex ? (sex === 'male' ? 3400 : 2600) : null
      return { target: ai, upperLimit: null, warningText: () => '' }
    }
    case 'zincMg': {
      // IOM 2001: RDA Male 11 mg, Female 8 mg; UL 40 mg.
      const rda = sex ? (sex === 'male' ? 11 : 8) : null
      return {
        target: rda,
        upperLimit: 40,
        warningText: () => 'Above 40 mg upper limit (IOM 2001)',
      }
    }
    case 'vitaminB12Mcg':
      // IOM 1998: RDA 2.4 mcg for all adults 19+. No UL established.
      return { target: profile ? 2.4 : null, upperLimit: null, warningText: () => '' }
    case 'vitaminCMg': {
      // IOM 2000 ("Dietary Reference Intakes for Vitamin C, ..."): RDA Male 90 mg, Female 75 mg; UL 2,000 mg.
      const rda = sex ? (sex === 'male' ? 90 : 75) : null
      return {
        target: rda,
        upperLimit: 2000,
        warningText: () => 'Above 2,000 mg upper limit (IOM 2000)',
      }
    }
    case 'vitaminAMcg': {
      // IOM 2001: RDA Male 900 mcg RAE, Female 700 mcg RAE; UL 3,000 mcg (preformed retinol).
      const rda = sex ? (sex === 'male' ? 900 : 700) : null
      return {
        target: rda,
        upperLimit: 3000,
        warningText: () => 'Above 3,000 mcg upper limit for retinol (IOM 2001)',
      }
    }
    case 'folateMcg':
      // IOM 1998: RDA 400 mcg DFE for all adults 19+; UL 1,000 mcg (synthetic folic acid).
      return {
        target: profile ? 400 : null,
        upperLimit: 1000,
        warningText: () => 'Above 1,000 mcg upper limit for folic acid (IOM 1998)',
      }
  }
}

/**
 * Evaluates daily micronutrient totals (from `Nutrients.sodiumMg` + `Minerals`) against
 * scientific targets and Tolerable Upper Intake Levels for the given profile.
 */
export function evaluateMicronutrients(
  totals: Pick<Nutrients, 'sodiumMg'>,
  minerals: Minerals,
  profile: Profile | null,
): MicronutrientStatus[] {
  return MICRONUTRIENT_LIST.map(({ nutrient, label, unit, decimals }) => {
    const raw = nutrient === 'sodiumMg' ? totals.sodiumMg : (minerals[nutrient] ?? null)
    const amount = raw === null || raw === undefined ? null : raw
    const ref = referenceFor(nutrient, profile)
    const exceedsLimit = amount !== null && ref.upperLimit !== null && amount > ref.upperLimit
    return {
      nutrient,
      label,
      unit,
      decimals,
      amount,
      target: ref.target,
      isLimit: ref.isLimit,
      upperLimit: ref.upperLimit,
      exceedsLimit,
      warning: exceedsLimit && ref.upperLimit !== null ? ref.warningText(ref.upperLimit) : null,
    }
  })
}
