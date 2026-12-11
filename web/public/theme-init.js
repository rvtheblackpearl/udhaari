// Runs before Angular boots (see index.html).
    // One-time move of saved data from the old "udhaar_" keys to "udhaari_".
    try {
      ['theme', 'token', 'user', 'mock_db'].forEach(function (k) {
        var old = localStorage.getItem('udhaar_' + k);
        if (old !== null && localStorage.getItem('udhaari_' + k) === null) localStorage.setItem('udhaari_' + k, old);
        localStorage.removeItem('udhaar_' + k);
      });
    } catch (e) {}
    // Apply the saved theme before Angular boots, so there is no flash of the default theme.
    try {
      var t = localStorage.getItem('udhaari_theme');
      if (t === 'dark') t = 'midnight';
      if (t === 'light') t = 'minimal';
      if (!/^(minimal|midnight|bahi|vivid|sunset)$/.test(t || '')) {
        t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'midnight' : 'minimal';
      }
      document.documentElement.setAttribute('data-theme', t);
    } catch (e) {}
