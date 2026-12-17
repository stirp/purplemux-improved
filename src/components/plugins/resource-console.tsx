import { useEffect } from 'react';
import useTerminal from '@/hooks/use-terminal';
import useTerminalWebSocket from '@/hooks/use-terminal-websocket';

const ResourceConsole = ({ id, onEnded }: { id: string; onEnded: () => void }) => {
  const { terminalRef, fit, focus, isReady, write, reset } = useTerminal({
    onInput: (data) => sendStdin(data), onResize: (cols, rows) => sendResize(cols, rows),
  });
  const { connect, disconnect, sendResize, sendStdin } = useTerminalWebSocket({
    onData: write, onSessionEnded: onEnded, onConnected: () => { reset(); focus(); },
  });
  useEffect(() => {
    if (!isReady) return;
    const { cols, rows } = fit();
    connect(`pmx-${id}`, cols, rows);
    return disconnect;
  }, [id, isReady, fit, connect, disconnect]);
  return <div className="h-full min-h-0 w-full bg-black p-1" ref={terminalRef} />;
};
export default ResourceConsole;
