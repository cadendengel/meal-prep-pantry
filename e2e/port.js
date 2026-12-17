import net from 'node:net';

/**
 * Whether anything accepts a TCP connection to the port on either loopback
 * address, since "localhost" can resolve to either. A trial listen() would
 * not do: on Windows it can succeed while another process holds the port on
 * a different address.
 *
 * @param {number} port - Port to probe
 * @returns {Promise<boolean>} True if either address connects
 */
export async function isPortTaken(port) {
  const results = await Promise.all(
    ['127.0.0.1', '::1'].map(
      (host) =>
        new Promise((resolve) => {
          const socket = net.connect({ host, port });
          const done = (connected) => {
            socket.destroy();
            resolve(connected);
          };
          socket.once('connect', () => done(true));
          // Refused, or no IPv6 on this machine: nothing is listening there.
          socket.once('error', () => done(false));
        })
    )
  );
  return results.includes(true);
}
