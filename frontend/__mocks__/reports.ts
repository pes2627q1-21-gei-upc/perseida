// Simulated API responses for the reports queue tests (TG-80). Shape of ReportResponse.

export function makeReport(n: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `01a1bd9a-0000-7000-8000-${String(n).padStart(12, '0')}`,
    reporter_id: '01a1bd9a-0000-7000-8000-0000000000aa',
    content_type: 'post',
    content_id: `01a1bd9a-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`,
    reason: 'spam',
    details: null,
    content_excerpt: `Contingut denunciat ${n}`,
    content_image_url: null,
    status: 'pending',
    created_at: '2026-11-17T10:00:00Z',
    ...overrides,
  };
}

export function makeReportPage(items: unknown[], nextCursor: string | null = null) {
  return { items, next_cursor: nextCursor };
}
