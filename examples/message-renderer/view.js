(() => {
  const { renderer } = window.pmux;
  const context = renderer.context;
  const result = context.result;
  const output = result.output || result.summary || '';
  renderer.render({
    type: 'blocks',
    blocks: [
      { type: 'markdown', value: `**示例 renderer** · ${context.kind}` },
      { type: 'text', value: output },
    ],
  });
})();
