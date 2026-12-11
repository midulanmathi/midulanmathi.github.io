(() => {
  const controls = document.querySelector('.view-switch');
  const shelves = document.querySelectorAll('.shelf');
  const items = document.querySelectorAll('.shelf > details');

  // Keep the actual note in its disclosure. Extend it to both shelf edges
  // and clear the tallest label in this row, including after a font swap.
  function alignNote(item) {
    if (!item.open) return;
    const shelf = item.parentElement;
    const bounds = shelf.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    const height = item.querySelector('summary').offsetHeight;
    let tallest = height;
    for (const other of shelf.children) {
      if (other.offsetTop === item.offsetTop) {
        tallest = Math.max(tallest, other.querySelector('summary').offsetHeight);
      }
    }
    const style = item.querySelector('p').style;
    style.width = bounds.width + 'px';
    style.marginLeft = (bounds.left - box.left) + 'px';
    style.marginTop = (tallest - height + 12) + 'px';
    style.setProperty('--tab', (box.left - bounds.left + box.width / 2) + 'px');
  }

  function alignOpen() {
    for (const item of items) alignNote(item);
  }

  const observer = new ResizeObserver(alignOpen);
  for (const item of items) {
    observer.observe(item.querySelector('summary'));
    item.addEventListener('toggle', () => alignNote(item));
  }
  // Fixed-width spines can wrap without changing their own dimensions.
  window.addEventListener('resize', alignOpen);

  const buttons = controls.querySelectorAll('button');
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const option of buttons) option.setAttribute('aria-pressed', String(option === button));
      for (const shelf of shelves) shelf.classList.toggle('spines', button.dataset.view === 'spines');
      alignOpen();
    });
  }
  controls.hidden = false;
})();
