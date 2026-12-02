import {
  Buildings,
  CalendarBlank,
  Calendar,
  CircleIcon as Circle,
  CircleDashed,
  CircleHalfTilt,
  Clock,
  Crosshair,
  Flag,
  Gauge,
  Globe,
  Info,
  Lightning,
  MapPinLine,
  Moon,
  Percent,
  Rocket,
  Ruler,
  ShootingStar,
  Stack,
  Sun,
  SunDim,
  Timer,
  type Icon,
} from 'phosphor-react-native';

import { DASH } from '../../details/formatters';
import type { InstrumentIconName, InstrumentSpec } from '../../details/instrumentSpecs';
import type { InstrumentCardProps } from './InstrumentCard';

/** The Phosphor icon of every name the specs can ask for: this screen owns the map. */
const ICONS: Record<InstrumentIconName, Icon> = {
  Buildings,
  Calendar,
  CalendarBlank,
  CircleIcon as Circle,
  CircleDashed,
  CircleHalfTilt,
  Clock,
  Crosshair,
  Flag,
  Gauge,
  Globe,
  Info,
  Lightning,
  MapPinLine,
  Moon,
  Percent,
  Rocket,
  Ruler,
  ShootingStar,
  Stack,
  Sun,
  SunDim,
  Timer,
};

/** A card of the grid from a spec: the same texts, with the icon drawn. */
export function cardOf(
  spec: InstrumentSpec,
  accessory?: InstrumentCardProps['accessory'],
): InstrumentCardProps & { key: string } {
  return {
    key: spec.key,
    label: spec.label,
    // The card draws the dash itself when it has no value.
    valueText: spec.valueText === DASH ? null : spec.valueText,
    unitText: spec.unitText,
    caption: spec.caption,
    a11yLabel: spec.a11yLabel,
    icon: ICONS[spec.iconKey],
    iconWeight: spec.iconWeight,
    featured: spec.featured,
    accessory,
  };
}
