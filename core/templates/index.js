/* Template registry. To add a template, create a file next to this one and list it below:
   the web app, the PDF and Word renderers and the Telegram buttons all read THEMES.

   Fields: label, note, head/body fonts, accent/ink/muted colours (hex without #),
   nameSz/headSz/bodySz (half-points, as in Word), nameAlign, nameCaps, headSpacing,
   rule ('bottom' | 'both' | 'none' | 'thick'), ruleColor, companyAccent, headlineItalic.
   Optional: headlineColor, justify, roleFirst ('date'), margin (pt), lineHeight. */
import modern from './modern.js';
import executive from './executive.js';
import minimal from './minimal.js';
import compact from './compact.js';

export const THEMES = { modern, executive, minimal, compact };
export const TEMPLATE_IDS = Object.keys(THEMES);
export const DEFAULT_TEMPLATE = 'modern';
export const getTemplate = key => THEMES[key] || THEMES[DEFAULT_TEMPLATE];
