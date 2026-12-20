(() => {
  const { rpc, commands, settings, status } = window.pmux;
  const root = document.getElementById('root');
  const config = settings.get();
  if (config.density === '紧凑') root.className = 'compact';
  let generation = 0;
  const refresh = async (context) => {
    const current = ++generation;
    const { name, sessionCount } = await rpc.call('overview.get', {});
    if (current !== generation) return;
    const heading = document.createElement('h1');
    heading.textContent = name;
    root.replaceChildren(heading);
    if (context?.sourceTabId) {
      const source = document.createElement('p');
      source.textContent = `来源标签 · ${context.sourceTabId}`;
      root.append(source);
    }
    if (config.count) {
      const count = document.createElement('p');
      count.textContent = `终端会话 · ${sessionCount}`;
      root.append(count);
      status.update('sessions', count.textContent, sessionCount >= config.warning ? 'warning' : 'success');
    }
  };
  commands.register('refresh', refresh);
  void refresh();
})();
