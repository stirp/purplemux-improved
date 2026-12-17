(() => {
  const { rpc, commands, settings } = window.pmux;
  const root = document.getElementById('root');
  const refresh = async () => {
    const { name, sessionCount } = await rpc.call('overview.get', {});
    const heading = document.createElement('h1');
    heading.textContent = name;
    root.replaceChildren(heading);
    if (settings.get().count) {
      const count = document.createElement('p');
      count.textContent = `终端会话 · ${sessionCount}`;
      root.append(count);
    }
  };
  commands.register('refresh', refresh);
  void refresh();
})();
