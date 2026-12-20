const steps = ['home', 'coffee', 'logged', 'report', 'answer'];
const panel = document.querySelector<HTMLElement>('#panel')!;
const tour = document.querySelector<HTMLElement>('#tour')!;
const language = document.querySelector<HTMLAnchorElement>('.language')!;
const locale = document.documentElement.lang;
let current = 'home';
function show(step: string, focus = true) {
  current = steps.includes(step) ? step : 'home';
  const home = current === 'home';
  document.querySelector<HTMLElement>('#cover')!.hidden = !home;
  panel.hidden = home;
  panel.querySelectorAll<HTMLElement>('[data-step]').forEach((section) => {
    section.hidden = section.dataset.step !== current;
    if (focus && !section.hidden) section.querySelector('h2')?.focus({ preventScroll: true });
  });
  if (focus && home) document.querySelector<HTMLButtonElement>('[data-start]')?.focus();
}
document.querySelectorAll('[data-start]').forEach((button) =>
  button.addEventListener('click', () => {
    show('coffee');
    tour.scrollIntoView({ block: 'center' });
  }),
);
panel
  .querySelectorAll<HTMLElement>('[data-next]')
  .forEach((button) => button.addEventListener('click', () => show(button.dataset.next!)));
language.addEventListener('click', () => {
  const url = new URL(language.href);
  url.searchParams.delete('step');
  if (current !== 'home') {
    url.searchParams.set('step', current);
    url.hash = 'tour';
  } else url.hash = location.hash;
  try {
    localStorage.setItem('masarifi-language', locale === 'ar' ? 'en' : 'ar');
  } catch {}
  language.href = url.href;
});
const params = new URLSearchParams(location.search);
try {
  if (locale === 'ar' && localStorage.getItem('masarifi-language') === 'en')
    location.replace('/en/' + location.search + location.hash);
} catch {}
show(params.get('step') || 'home', false);
if (params.has('step')) history.replaceState(null, '', location.pathname + location.hash);

document.querySelector('[data-ask]')?.addEventListener('click', () => {
  show('answer');
  tour.scrollIntoView({ block: 'center' });
});
document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((button) => {
  button.addEventListener('click', () => {
    for (const tab of document.querySelectorAll('[data-tab]'))
      tab.setAttribute('aria-pressed', String(tab === button));
    for (const feature of document.querySelectorAll<HTMLElement>('[data-feature]'))
      feature.hidden = feature.dataset.feature !== button.dataset.tab;
  });
});
document.querySelector('.mobile-nav')?.addEventListener('click', (event) => {
  if (event.target instanceof HTMLAnchorElement)
    document.querySelector('.mobile-nav')?.removeAttribute('open');
});
