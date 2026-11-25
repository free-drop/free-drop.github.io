/**
 * Create a reusable warning banner using text-only DOM content.
 * @param {{title: string, message: string, items: string[]}} warning Warning content
 * @returns {HTMLElement} Accessible warning banner
 */
export function renderWarningBanner({ title, message, items }) {
  const banner = document.createElement('aside');
  banner.className = 'placeholder-warning';
  banner.setAttribute('role', 'alert');

  const heading = document.createElement('strong');
  heading.textContent = title;
  banner.appendChild(heading);

  const description = document.createElement('p');
  description.textContent = message;
  banner.appendChild(description);

  if (items.length) {
    const list = document.createElement('ul');
    items.forEach(item => {
      const entry = document.createElement('li');
      entry.textContent = item;
      list.appendChild(entry);
    });
    banner.appendChild(list);
  }
  return banner;
}
