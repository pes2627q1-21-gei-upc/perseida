import { touch } from './layout';
import { typography } from './typography';

/**
 * Height of the floating tab bar of the (app) layout: a 48 dp target plus its caption label, over
 * the bottom safe area. The toast sits on top of it.
 */
export function tabBarHeight(bottomInset: number): number {
  return touch.min + typography.caption.lineHeight + bottomInset;
}
