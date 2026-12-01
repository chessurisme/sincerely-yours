(function () {
  var share = JSON.parse(document.getElementById("share").textContent);
  var go = function () { location.replace(share && share.tooBig ? "/?shared=too-big" : "/?shared=1"); };
  if (!share || !window.indexedDB) return go();
  // Opened as it is (no version): the app's own src/models/db.js upgrades it if it must.
  var req = indexedDB.open(share.database);
  req.onupgradeneeded = function () {
    var db = req.result;
    if (!db.objectStoreNames.contains("notes")) db.createObjectStore("notes", { keyPath: "id" }).createIndex("createdAt", "createdAt");
    if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });
    if (!db.objectStoreNames.contains("files")) db.createObjectStore("files", { keyPath: "id" });
  };
  req.onerror = function () { location.replace("/?shared=failed"); };
  req.onsuccess = function () {
    var db = req.result;
    if (!db.objectStoreNames.contains("settings") || !db.objectStoreNames.contains("files")) return go();
    var t = db.transaction(["settings", "files"], "readwrite");
    var metas = share.files.map(function (f) {
      var bin = atob(f.data), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var id = crypto.randomUUID ? crypto.randomUUID() : "n-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
      var meta = { id: id, name: f.name, type: f.type, size: bytes.length };
      t.objectStore("files").put({ id: id, name: f.name, type: f.type, size: bytes.length, bytes: bytes.buffer, storedAt: new Date().toISOString() });
      return meta;
    });
    var pending = t.objectStore("settings").get("sharedDraft");
    pending.onsuccess = function () {
      var prev = pending.result && pending.result.value;
      t.objectStore("settings").put({ key: "sharedDraft", value: { at: Date.now(), title: share.title || (prev && prev.title) || "", text: [prev && prev.text, share.text].filter(Boolean).join("\n\n"), files: ((prev && prev.files) || []).concat(metas), card: prev && (prev.text || (prev.files || []).length) ? null : share.card } });
    };
    t.oncomplete = go;
    t.onerror = t.onabort = function () { location.replace("/?shared=failed"); };
  };
})();
