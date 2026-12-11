/* CertMinder downloads: a signed-in visitor picks a file, the site asks for a short-lived link (/api/download,
   answered by server.js locally or pages-api.js on the live site, both signed with the visitor's own session so
   the private bucket's rule decides), then the browser follows it and the file downloads. */
(function () {
  var dlg = document.getElementById('cm-download');
  if (!dlg) return;
  var note = dlg.querySelector('.note');
  Array.prototype.forEach.call(dlg.querySelectorAll('[data-dl]'), function (b) {
    b.addEventListener('click', function (e) {
      e.preventDefault();
      var file = b.getAttribute('data-dl');
      note.className = 'note'; note.textContent = 'Getting your download...';
      fetch('/api/download?product=certminder&file=' + encodeURIComponent(file), { credentials: 'same-origin' })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (r) {
          if (!r.ok || !r.d.url) { note.className = 'note err'; note.textContent = r.d.error || 'That did not work. Try again.'; return; }
          note.className = 'note live'; note.textContent = 'Your download of ' + file + ' has started. Then follow the install guide.';
          location.href = r.d.url;
        })
        .catch(function () { note.className = 'note err'; note.textContent = 'The site is not answering. Try again in a moment.'; });
    });
  });
})();
