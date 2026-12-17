(() => {
  const root = document.getElementById('root');
  const button = document.createElement('button');
  const status = document.createElement('p');
  root.append(button, status);
  button.textContent = '开始计时';
  let key;
  button.onclick = async () => {
    button.disabled = true;
    key ??= String(Date.now());
    try {
      const id = await window.pmux.rpc.call('timer.start', key);
      status.textContent = `已登记 ${id}。可关闭此面板，到「设置 → 插件 → 插件后台任务」查看或取消。`;
      key = undefined;
    } catch (e) {
      status.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
})();
