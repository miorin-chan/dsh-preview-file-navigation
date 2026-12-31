export const SECTION_VIEWS = ['recent', 'all', 'collapsed'] as const
export type SectionView = typeof SECTION_VIEWS[number]
export const DEFAULT_VIEW: SectionView = 'recent'

export interface FileSettings { defaultView: SectionView }

export function isSectionView(value: unknown): value is SectionView {
  return SECTION_VIEWS.some(view => value === view)
}
