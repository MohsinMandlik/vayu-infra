// Lightweight sidebar scroll-spy & active-link highlighter (zero dependencies)
(() => {
  function initNav() {
    const links = Array.from(document.querySelectorAll('.pi-sidebar .pi-nav-link[href^="#"]'));
    if (!links.length) return;

    const sectionMap = links
      .map((link) => {
        const id = link.getAttribute('href').slice(1);
        const target = document.getElementById(id);
        return target ? { id, link, target } : null;
      })
      .filter(Boolean);

    function setActive(activeLink) {
      links.forEach((l) => l.classList.toggle('active', l === activeLink));
    }

    links.forEach((link) => {
      link.addEventListener('click', () => setActive(link));
    });

    if ('IntersectionObserver' in window && sectionMap.length) {
      const observer = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((e) => e.isIntersecting)
            .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
          if (visible.length) {
            const match = sectionMap.find((s) => s.target === visible[0].target);
            if (match) setActive(match.link);
          }
        },
        { rootMargin: '-12% 0px -65% 0px', threshold: 0 }
      );
      sectionMap.forEach((s) => observer.observe(s.target));
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNav);
  } else {
    initNav();
  }
})();
