import {
  DefectDescriptionSpec,
  DefectNote,
  LocationSpec,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
} from '../types/qc';

export const INITIAL_SECTIONS: ResponsibleSectionSpec[] = [];

export const INITIAL_LINES: ProductionLineSpec[] = [
  {
    id: 'line-ac',
    name: 'AC Line',
    active: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'line-dc',
    name: 'DC Line',
    active: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export const INITIAL_LOCATIONS: LocationSpec[] = [
  {
    id: 'loc-before',
    name: 'Before',
    active: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'loc-after',
    name: 'After',
    active: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export const INITIAL_MODELS: ProductModel[] = [];

export const INITIAL_PARTS: PartSpec[] = [];

export const INITIAL_DEFECT_DESCRIPTIONS: DefectDescriptionSpec[] = [];

export const INITIAL_DEFECT_NOTES: DefectNote[] = [];
