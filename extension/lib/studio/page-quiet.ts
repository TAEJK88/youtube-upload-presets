import { uploadDialogOpen } from './automation';
import { pageUploadText } from './queue-batch';
import { SEL } from './sel';
import { TXT } from './txt';

// May something the user did not press move this page? Only from a page that is read, not worked
// in (the dashboard, Content, Analytics), with no dialog, no text being typed and no ticked videos.
const READ_PAGE = /^\/(channel\/UC[\w-]+(\/(videos|analytics)(\/.*)?)?\/?)?$/;
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const shown = (el: Element): boolean => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const anyShown = (sel: string): boolean => [...document.querySelectorAll(sel)].some(shown);

// A focused field inside a web component: the document only names its host.
function focused(): Element | null {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

// An upload goes on after its dialog closed, and nothing on the page is sure to say so: once one was
// open, this page is not left by itself until it loads again. Asked on every tick.
let uploadSeen = false;
export function noteUploads(): void {
  uploadSeen ||= uploadDialogOpen();
}

// Where a round that is under way finds the page, its own invite cards and lists included: 'left' is
// a page the user went to work on, 'typing' passes.
const INVITE_PATH = /^\/channel\/UC[\w-]+\/collaboration\//;
export function pageNow(): 'free' | 'typing' | 'left' {
  if (!(READ_PAGE.test(location.pathname) || INVITE_PATH.test(location.pathname)) || uploadDialogOpen()) return 'left';
  return focused()?.matches(TYPING) ? 'typing' : 'free';
}

export function pageQuiet(): boolean {
  if (uploadSeen || pageUploadText() !== null) return false;
  if (!READ_PAGE.test(location.pathname)) return false;
  // `d`: a dialog the address opens (an upload's details, an invite); `sttick`: a switch still landing
  const q = new URLSearchParams(location.search);
  if (q.has('d') || q.has('sttick')) return false;
  if (focused()?.matches(TYPING)) return false;
  return !anyShown(`${SEL.anyDialog}, ${SEL.bulkActions}`) && !TXT.noPermission.test(document.body.innerText || '');
}
