import { describe, expect, it } from 'vitest';
import { ABOUT_HTML, FEEDBACK_EMAIL, OWNER } from './about';

describe('the About box', () => {
  it('covers iMovie, feedback, privacy and copyright', () => {
    const div = document.createElement('div');
    div.innerHTML = ABOUT_HTML;
    const headings = [...div.querySelectorAll('h3')].map((h) => h.textContent);
    expect(headings).toEqual([
      'Using it in iMovie',
      'Feedback',
      'Privacy',
      'Copyright',
    ]);
    expect(div.textContent).toContain(`© 2026 ${OWNER}`);
    expect(div.querySelector<HTMLAnchorElement>('a.btn')!.href).toBe(
      `mailto:${FEEDBACK_EMAIL}?subject=Overlay%20Maker%20feedback`,
    );
  });
});
