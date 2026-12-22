const state = document.querySelector('#state')!;
const pair = document.querySelector<HTMLFormElement>('#pair')!;
const controls = document.querySelector<HTMLElement>('#controls')!;
const report = document.querySelector<HTMLInputElement>('#report')!;
const limits = document.querySelector<HTMLButtonElement>('#limits')!;
let busy = false;

async function update(message: object) {
  if (busy) return;
  busy = true;
  const buttons = [...document.querySelectorAll('button')];
  buttons.forEach(button => { button.disabled = true; });
  try {
    const result = await chrome.runtime.sendMessage(message);
    if (!result || result.error) throw new Error(result?.error ?? 'Extension worker did not respond.');
    pair.hidden = result.paired;
    controls.hidden = !result.paired;
    report.checked = result.report;
    report.disabled = !result.tracking;
    limits.hidden = result.tracking;
    state.textContent = result.message ?? (result.paired ? 'Paired.' : 'Enter a browser pairing code from your parent.');
  } catch (error) {
    state.textContent = error instanceof Error ? error.message : 'Action failed.';
  } finally {
    busy = false;
    buttons.forEach(button => { button.disabled = false; });
  }
}

pair.addEventListener('submit', event => {
  event.preventDefault();
  void update({ type: 'pair', code: String(new FormData(pair).get('code')).trim() });
});
document.querySelector('#sync')!.addEventListener('click', () => void update({ type: 'sync' }));
report.addEventListener('change', () => void update({ type: 'report', enabled: report.checked }));
limits.addEventListener('click', async () => {
  // Chromium requires the optional permission request to begin in this user gesture.
  await chrome.permissions.request({ permissions: ['tabs'] });
  await update({ type: 'sync' });
});
void update({ type: 'status' });
