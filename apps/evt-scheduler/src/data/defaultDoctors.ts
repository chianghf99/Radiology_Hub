import type { DoctorConfig } from '../types';

export const DOCTOR_COLOR_PALETTE = [
  '#00B0F0', // 亮藍
  '#00B050', // 翠綠
  '#E6B8B7', // 粉紅
  '#FF0000', // 正紅
  '#E26B0A', // 橘棕
  '#B7DEE8', // 淺藍
  '#9BBB59', // 橄欖綠
  '#B1A0C7', // 淡紫
  '#FFC000', // 金黃
  '#FCD5B4', // 杏桃
];

export function createDefaultDoctors(): DoctorConfig[] {
  return [
    {
      id: 'doc-1',
      name: '黃俊肇',
      color: '#00B0F0',
      unavailableDays: [],
      allowedDays: [],
      fixedOffWeekdays: [2],
      fixedOffMode: 'hard',
      shiftPreference: 'inherit',
      maxConsecutive: null,
    },
    {
      id: 'doc-2',
      name: '周兆亮',
      color: '#00B050',
      unavailableDays: [],
      allowedDays: [],
      fixedOffWeekdays: [3],
      fixedOffMode: 'hard',
      shiftPreference: 'inherit',
      maxConsecutive: null,
    },
    {
      id: 'doc-3',
      name: '黃勇評',
      color: '#E6B8B7',
      unavailableDays: [],
      allowedDays: [],
      fixedOffWeekdays: [3],
      fixedOffMode: 'hard',
      shiftPreference: 'inherit',
      maxConsecutive: null,
      defaultBrushMode: 'allowed',
    },
    {
      id: 'doc-4',
      name: '姜信帆',
      color: '#FF0000',
      unavailableDays: [],
      allowedDays: [],
      fixedOffWeekdays: [],
      fixedOffMode: 'hard',
      shiftPreference: 'inherit',
      maxConsecutive: null,
    },
    {
      id: 'doc-5',
      name: '謝棖智',
      color: '#E26B0A',
      unavailableDays: [],
      allowedDays: [],
      fixedOffWeekdays: [],
      fixedOffMode: 'hard',
      shiftPreference: 'inherit',
      maxConsecutive: null,
    },
    {
      id: 'doc-6',
      name: '魏士揚',
      color: '#B7DEE8',
      unavailableDays: [],
      allowedDays: [],
      fixedOffWeekdays: [],
      fixedOffMode: 'hard',
      shiftPreference: 'inherit',
      maxConsecutive: null,
    },
  ];
}
