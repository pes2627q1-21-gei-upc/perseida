import Svg, { Line, Path, Rect } from 'react-native-svg';

/**
 * Telescope on a tripod, drawn like the phosphor "regular" icons (256 grid, rounded 16 stroke, no
 * fill) so it sits next to them in the action bar. Decorative: the button carries the name.
 */
export function TelescopeIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      stroke={color}
      strokeWidth={16}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
    >
      <Rect x={44} y={72} width={140} height={52} rx={8} transform="rotate(-20 114 98)" />
      <Line x1={176} y1={52} x2={196} y2={106} />
      <Line x1={128} y1={132} x2={128} y2={156} />
      <Path d="M128 156 L76 224" />
      <Path d="M128 156 L180 224" />
      <Line x1={128} y1={156} x2={128} y2={224} />
    </Svg>
  );
}
