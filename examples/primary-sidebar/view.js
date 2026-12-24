(() => {
  const root = document.getElementById('root');
  const heading = document.createElement('h1');
  heading.textContent = '主侧栏示例';
  const body = document.createElement('p');
  body.textContent = '这里是插件提供的工作区内容区。顶部节点、插件管理、恢复入口、设置和退出仍由 Purplemux 宿主保留。';
  root.append(heading, body);
})();
