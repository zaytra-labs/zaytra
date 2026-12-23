import { createServer, type AddressInfo, type Socket } from "node:net";

/** Loopback SMTP sink, only for synthetic mail. Never logs a message or returns one to IAM. */
export async function testSmtp(port = 0) {
  const mail: Array<{ text: string; id: string; recipient: string }> = [];
  let transientFailures = 0;
  let permanentFailures = 0;
  const connections = new Set<Socket>();
  const server = createServer((socket) => {
    connections.add(socket);
    socket.on("error", () => socket.destroy());
    socket.once("close", () => connections.delete(socket));
    socket.setEncoding("utf8");
    socket.write("220 localhost ESMTP\r\n");
    let buffer = "",
      recipient = "";
    let data: string[] | undefined;
    socket.on("data", (chunk) => {
      buffer += chunk;
      while (buffer.includes("\r\n")) {
        const end = buffer.indexOf("\r\n");
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data) {
          if (line !== ".") {
            data.push(line);
            continue;
          }
          const [headers, ...body] = data.join("\n").split("\n\n");
          const text = body
            .join("\n\n")
            .replace(/=\n/gu, "")
            .replace(/=([0-9A-F]{2})/gu, (_, hex: string) =>
              String.fromCharCode(parseInt(hex, 16)),
            );
          // Nodemailer folds a long delivery/installation Message-ID after the colon.
          const unfolded = headers.replace(/\n[ \t]+/gu, " ");
          mail.push({
            text,
            id: unfolded.match(/^Message-ID:[ \t]*(.+)$/imu)?.[1]?.trim() ?? "",
            recipient,
          });
          data = undefined;
          if (permanentFailures > 0) {
            permanentFailures--;
            socket.write("550 address rejected\r\n");
          } else if (transientFailures > 0) {
            transientFailures--;
            socket.write("451 retry later\r\n");
          } else {
            socket.write("250 OK\r\n");
          }
        } else if (line.startsWith("EHLO")) {
          socket.write("250-localhost\r\n250 8BITMIME\r\n");
        } else if (line.startsWith("DATA")) {
          data = [];
          socket.write("354 go ahead\r\n");
        } else if (line.startsWith("QUIT")) {
          socket.end("221 bye\r\n");
        } else {
          if (line.startsWith("RCPT TO:")) {
            recipient = line.slice(8).trim();
          }
          socket.write("250 OK\r\n");
        }
      }
    });
  });
  await new Promise<void>((resolve, reject) =>
    server.once("error", reject).listen(port, "127.0.0.1", resolve),
  );
  return {
    env: {
      IAM_PLATFORM_SMTP_URL: "smtp://127.0.0.1:" + (server.address() as AddressInfo).port,
      IAM_PLATFORM_EMAIL_FROM: "system@example.test",
      IAM_PLATFORM_EMAIL_NAME: "Example",
      IAM_LOCAL_MAILPIT: "true",
    },
    mail,
    failOnce() {
      transientFailures++;
    },
    rejectOnce() {
      permanentFailures++;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        // A raw net.Server does not have http.Server.closeAllConnections().
        for (const socket of connections) {
          socket.destroy();
        }
      }),
  };
}
