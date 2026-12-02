
(() => {
 const restore = details => {
  const home = details.__floraPickerHome;
  details.classList.remove('plant-growing-picker-portal');
  if (home && home.parent && home.parent.isConnected) {
   home.parent.insertBefore(details,home.next && home.next.parentNode === home.parent ? home.next : null);
  }
  details.__floraPickerHome = null;
 };
 ['plant-medium-dropdown','plant-setup-dropdown'].forEach(id => {
  const details = document.getElementById(id);
  if (!details || details.dataset.bodyPortalBound === 'true') return;
  details.dataset.bodyPortalBound = 'true';
  details.addEventListener('toggle',() => {
   if (details.open) {
    if (!details.__floraPickerHome) details.__floraPickerHome = {parent:details.parentNode,next:details.nextSibling};
    details.classList.add('plant-growing-picker-portal');
    document.body.appendChild(details);
   } else if (details.classList.contains('plant-growing-picker-portal')) restore(details);
  });
 });
 document.addEventListener('click',event => {
  const details = document.querySelector('body > details.plant-growing-picker-portal[open]');
  if (!details) return;
  const panel = details.querySelector('.plant-picker-panel');
  if (panel && !panel.contains(event.target)) details.open = false;
 },true);
})();
