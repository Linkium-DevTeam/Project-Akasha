try {
  var saved = localStorage.getItem('color-scheme');
  if (saved === 'light' || saved === 'dark') {
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', saved);
  }
  var accent = localStorage.getItem('akasha-accent');
  if (accent === 'aether' || accent === 'sakura' || accent === 'jade' || accent === 'amber') {
    document.documentElement.setAttribute('data-accent', accent);
  }
} catch (_) {}
