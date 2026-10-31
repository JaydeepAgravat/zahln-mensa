import {
  attentionReason,
  checkingPhase,
  orderStatus,
  paymentStatus,
  refundStatus,
  type StatusStyle,
} from '@mensa/tokens';
import { describe, expect, it } from 'vitest';
import { icons } from './icons';

describe('icons', () => {
  it.each(Object.entries(icons))('%s is a 24 × 24 Material SVG', (_, svg) => {
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox="0 0 24 24"');
    // No fixed colour in the file: the icon takes the text colour (fill: currentColor in CSS).
    expect(svg).not.toMatch(/fill="#/);
  });

  it('has every icon a status uses', () => {
    const tables: Record<string, StatusStyle>[] = [
      orderStatus,
      paymentStatus,
      refundStatus,
      checkingPhase,
      attentionReason,
    ];
    const used = tables.flatMap((table) => Object.values(table).map((style) => style.icon));
    for (const name of used) expect(icons).toHaveProperty(name);
  });
});
