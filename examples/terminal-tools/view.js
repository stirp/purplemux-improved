(() => {
  const { terminal, viewId } = window.pmux;
  const root = document.getElementById('root');
  const add = (tag, text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    root.append(el);
    return el;
  };
  if (!terminal) {
    add('p', '选择当前工作区的终端，即可查看最近输出。');
    return;
  }
  const output = add('pre', '');
  const error = add('p', '');
  const button = (label, action) => {
    const el = add('button', label);
    el.onclick = async () => {
      el.disabled = true;
      error.textContent = '';
      try { await action(); }
      catch (e) { error.textContent = e.message; }
      finally { el.disabled = false; }
    };
  };
  const refresh = async () => {
    output.textContent = await terminal.read();
    output.scrollTop = output.scrollHeight;
  };
  if (viewId === 'shell') {
    const input = add('input', '');
    input.placeholder = '输入命令，点击发送执行';
    button('发送', async () => {
      if (!input.value) return;
      await terminal.send(input.value + '\r');
      input.value = '';
    });
  }
  button('刷新输出', refresh);
  button('关闭视图', terminal.requestClose);
  if (viewId === 'shell') button('请求结束', terminal.requestTerminate);
  refresh().catch((e) => { error.textContent = e.message; });
})();
