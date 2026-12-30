// В новом документе не даём странице создать соединение до сбора ICE.
for (const name of [
  "RTCPeerConnection",
  "webkitRTCPeerConnection",
  "mozRTCPeerConnection",
]) {
  if (name in window)
    Object.defineProperty(window, name, {
      value: undefined,
      configurable: false,
      writable: false,
    });
}
