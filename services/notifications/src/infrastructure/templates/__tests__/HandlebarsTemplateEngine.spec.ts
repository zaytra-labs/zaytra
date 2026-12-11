import { HandlebarsTemplateEngine } from "../HandlebarsTemplateEngine.js";
import { htmlToText } from "../NotificationTemplateRenderer.js";

const data = {
  project: { displayName: "Tom & Jerry" },
  link: "https://app.example/verify?token=a1&next=/home",
};

describe("HandlebarsTemplateEngine", () => {
  const engine = new HandlebarsTemplateEngine();

  it("SC-nd9a: escapes values in an HTML body", () => {
    expect(engine.render('<a href="{{url link}}">Open</a>', data, "body", "en", "html")).toBe(
      '<a href="https://app.example/verify?token&#x3D;a1&amp;next&#x3D;/home">Open</a>',
    );
  });

  it("SC-nd9a: keeps values unescaped in a subject and a plain-text part", () => {
    expect(engine.render("Welcome to {{project.displayName}}", data, "subject", "en", "text")).toBe(
      "Welcome to Tom & Jerry",
    );
    expect(engine.render("Open {{url link}}", data, "text", "en", "text")).toBe(
      "Open https://app.example/verify?token=a1&next=/home",
    );
  });

  it("SC-nd9b: keeps values unescaped in an SMS body", () => {
    expect(engine.render("{{project.displayName}}: {{url link}}", data, "sms", "en", "text")).toBe(
      "Tom & Jerry: https://app.example/verify?token=a1&next=/home",
    );
  });

  it("compiles the same source separately for each format", () => {
    const source = "{{project.displayName}}";
    expect(engine.render(source, data, "same", "en", "html")).toBe("Tom &amp; Jerry");
    expect(engine.render(source, data, "same", "en", "text")).toBe("Tom & Jerry");
  });
});

describe("htmlToText", () => {
  it("SC-nd9a: decodes the entities of an escaped HTML body once", () => {
    const engine = new HandlebarsTemplateEngine();
    const html = engine.render(
      '<p><a href="{{url link}}">{{url link}}</a></p>',
      data,
      "b",
      "en",
      "html",
    );
    expect(htmlToText(html)).toBe("https://app.example/verify?token=a1&next=/home");
    expect(htmlToText("<p>&amp;lt;b&amp;gt; &#39;x&#x27;</p>")).toBe("&lt;b&gt; 'x'");
    expect(htmlToText("<p>&copy; &trade; &euro; &constructor;</p>")).toBe("© ™ € &constructor;");
  });
});
