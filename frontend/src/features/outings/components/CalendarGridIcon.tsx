import Svg, { Path, Rect } from 'react-native-svg';

// Purely a drawing, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
const COLUMNS = [56, 96, 136, 176];
const ROWS = [116, 164];

/**
 * A calendar with its rings and a grid of days, as in the design of the bar of actions (TG-868):
 * no phosphor icon draws it. Same box and line weight as the phosphor ones around it.
 */
export function CalendarGridIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg testID="calendar-grid-icon" width={size} height={size} viewBox="0 0 256 256">
      <Rect
        x={32}
        y={40}
        width={192}
        height={184}
        rx={24}
        fill="none"
        stroke={color}
        strokeWidth={16}
      />
      <Path
        d="M80 24v32M176 24v32M32 88h192"
        stroke={color}
        strokeWidth={16}
        strokeLinecap="round"
      />
      {ROWS.map((y) =>
        COLUMNS.map((x) => (
          <Rect key={`${x}-${y}`} x={x} y={y} width={24} height={24} rx={4} fill={color} />
        )),
      )}
    </Svg>
  );
}
// Stryker restore all
