File: `cef-bridge.js`:

Shadow Rage CEF bridge using custom script named `cef-bridge.js`. Injected at the top of `<head>` in every HTML page served from **client_packages**. 

Provides the same globals RAGE's CEF does:

```JavaScript
mp.trigger(eventName, ...args) -> client-side mp.events handlers
mp.events.add()/remove()/call() -> receives browser.call(...) from client scripts
mp.invoke(name, ...args) -> built-in invokes (focus, chatMessage, command)
```

URLs RAGE's CEF resolves itself: http://package/... and package://... map to client_packages.
http://game-textures/ is RAGEs texture upload endpoint.

Pages often build these at runtime, so patch places URLs go through.