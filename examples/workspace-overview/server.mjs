const input = { parse: (data) => {
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length) throw Error();
  return {};
} };
const output = { parse: ({ name, sessionCount }) => {
  if (typeof name !== 'string' || !Number.isSafeInteger(sessionCount)) throw Error();
  return { name, sessionCount };
} };

export const activate = ({ rpc }) => {
  rpc.register('overview.get', { input, output }, (_, ctx) => ctx.host.workspace.getSummary());
};
