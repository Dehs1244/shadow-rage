(function () {
  var PKG = /^(?:https?:)?\/\/package\/|^package:\/\//i;
  var TEX = /^(?:https?:)?\/\/game-textures\//i;

  // ===== Dehs: fixes for CEF url resolveing.
  function fix(url) {
    return typeof url === 'string' &&
      PKG.test(url) ? url.replace(PKG, '/package/') : url;
  }

  function patchUrlProp(proto, prop) {
    var d = proto && Object.getOwnPropertyDescriptor(proto, prop);
    if (!d || !d.set) return;
    Object.defineProperty(proto, prop, {
      configurable: true,
      enumerable: d.enumerable,
      get: d.get,
      set: function (v) {
        d.set.call(this, fix(v));
      },
    });
  }
  // =====.


  [
    [window.HTMLScriptElement, 'src'],
    [window.HTMLLinkElement, 'href'],
    [window.HTMLImageElement, 'src'],
    [window.HTMLIFrameElement, 'src'],
    [window.HTMLMediaElement, 'src'],
    [window.HTMLSourceElement, 'src'],
    [window.HTMLAnchorElement, 'href'],
  ].forEach(function (p) {
    if (p[0]) {
      patchUrlProp(p[0].prototype, p[1]);
    }
  });

  var setAttr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    var n = String(name).toLowerCase();
    return setAttr.call(this, name, n === 'src' || n === 'href' ? fix(String(value)) : value);
  };

  var realFetch = window.fetch;
  window.fetch = function (input, init) {
    var url =
      typeof input === 'string' ? input : input && input.url;

    if (typeof url === 'string' && TEX.test(url))
      return Promise.resolve(new Response('', { status: 200 }));

    return realFetch.call(this, typeof input === 'string' ? fix(input) : input, init);
  };

  var xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var args = Array.prototype.slice.call(arguments);
    
    if (typeof url === 'string' && TEX.test(url)) 
      args[1] = 'data:text/plain,';
    else 
      args[1] = fix(url);

    return xhrOpen.apply(this, args);
  };

  new MutationObserver(function (records) {
    records.forEach(function (r) {
      r.addedNodes.forEach(function (node) {
        if (node.nodeType !== 1) return;
        var els = [node].concat(Array.prototype.slice.call(node.querySelectorAll('[src],[href]')));
        els.forEach(function (el) {
          ['src', 'href'].forEach(function (a) {
            var v = el.getAttribute && el.getAttribute(a);
            if (v && PKG.test(v)) setAttr.call(el, a, fix(v));
          });
        });
      });
    });
  }).observe(document.documentElement || document, { childList: true, subtree: true });
})();

(function () {
  var host = null;
  try {
    host = window.parent && window.parent !== window ? window.parent.__shadowrage : null;
  } catch (e) {
    host = null;
  }
  var frame = window.frameElement;
  var id = frame && frame.dataset ? Number(frame.dataset.browserId) : NaN;

  if (!host || !isFinite(id)) {
    console.warn('[Shadow Rage] CEF bridge: page is not running inside the Shadow Rage client; mp.* is a no-op here.');
  }

  var handlers = {};

  function dispatch(name, args) {
    var list = handlers[name];
    if (!list || !list.length) {
      if (host) host.cefWarn(id, 'browser.call("' + name + '") reached the page but no mp.events.add handler exists for it');
      return;
    }
    list.slice().forEach(function (fn) {
      try {
        fn.apply(null, args || []);
      } catch (e) {
        if (host) host.cefError(id, 'handler "' + name + '" threw: ' + (e && e.message ? e.message : e));
        console.error(e);
      }
    });
  }

  window.mp = {
    trigger: function (name) {
      var args = Array.prototype.slice.call(arguments, 1);
      if (host) host.cefTrigger(id, String(name), args);
    },
    invoke: function (name) {
      var args = Array.prototype.slice.call(arguments, 1);
      if (host) host.cefInvoke(id, String(name), args);
    },
    events: {
      add: function (name, fn) {
        if (typeof name === 'object' && name) {
          Object.keys(name).forEach(function (k) { window.mp.events.add(k, name[k]); });
          return;
        }
        (handlers[name] = handlers[name] || []).push(fn);
      },
      remove: function (name, fn) {
        if (!fn) { delete handlers[name]; return; }
        var list = handlers[name] || [];
        var i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
      },
      call: function (name) {
        dispatch(name, Array.prototype.slice.call(arguments, 1));
      },
      reset: function () { handlers = {}; },
    },
  };

  window.__shadowrageCef = {
    dispatch: dispatch
  };

  ['keydown', 'keyup'].forEach(function (type) {
    window.addEventListener(type, function (e) {
      if (host) {
        host.cefKey(id, type, e.keyCode, !!e.repeat);
      }
    }, true);
  });

  ['mousemove', 'mousedown', 'wheel'].forEach(function (type) {
    window.addEventListener(
      type,
      function (e) {
        if (host && host.cefPointer) host.cefPointer(id, e.clientX, e.clientY);
      },
      true,
    );
  });

  window.addEventListener('error', function (e) {
    if (host) {
      host.cefError(id, String(e.message) + ' @ ' + e.filename + ':' + e.lineno);
    }
  });

  window.addEventListener('unhandledrejection', function (e) {
    if (host) {
      host.cefError(id, 'Unhandled promise rejection: ' + (e.reason && e.reason.message ? e.reason.message : e.reason));
    }
  });

  function ready() {
    if (host) {
      host.cefDomReady(id);
    }
  }
  if (document.readyState === 'complete') {
    ready();
  }
  else
    window.addEventListener('load', ready, {
      once: true
    });
})();
