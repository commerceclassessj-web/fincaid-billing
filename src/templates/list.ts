import type { TemplateId } from '../db/types'

export const TEMPLATE_LIST: { id: TemplateId; name: string; paper: string; thumb: string; widthPx: number; pdf: 'a4' | 'a5' | 'roll' }[] = [
  { id: 'classic', name: 'Classic GST', paper: 'A4 · boxed', thumb: '#334155', widthPx: 794, pdf: 'a4' },
  { id: 'modern', name: 'Modern', paper: 'A4 · colour header', thumb: 'var(--accent)', widthPx: 794, pdf: 'a4' },
  { id: 'minimal', name: 'Minimal', paper: 'A4 · black and white', thumb: '#94A3B8', widthPx: 794, pdf: 'a4' },
  { id: 'compact', name: 'Compact', paper: 'A5 · small shops', thumb: '#64748B', widthPx: 559, pdf: 'a5' },
  { id: 'thermal3', name: 'Thermal 3 inch', paper: '80 mm roll', thumb: '#0F172A', widthPx: 302, pdf: 'roll' },
  { id: 'thermal2', name: 'Thermal 2 inch', paper: '58 mm roll', thumb: '#0F172A', widthPx: 219, pdf: 'roll' },
]

export const templateInfo = (id: TemplateId) => TEMPLATE_LIST.find((t) => t.id === id) ?? TEMPLATE_LIST[0]
