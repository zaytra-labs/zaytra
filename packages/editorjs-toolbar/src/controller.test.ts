import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { BlockAPI } from "@editorjs/editorjs";
import {
  blockFieldCommand,
  blockTypeCommand,
  createToolbarController,
  inlineCommand,
  insertBlockCommand,
  InvalidHrefError,
  linkCommand,
  type ToolbarCommand,
  type ToolbarController,
  type ToolbarEditor,
} from "./index.js";

interface FakeBlock {
  id: string;
  name: string;
  data: Record<string, unknown>;
  element: HTMLElement;
  api: BlockAPI;
  save: jest.Mock<() => Promise<unknown>>;
  dispatchChange: jest.Mock<() => void>;
}

const TEXT_BLOCKS = ["paragraph", "header", "list"];

const commands = {
  paragraph: blockTypeCommand({
    id: "paragraph",
    tool: "paragraph",
    sources: TEXT_BLOCKS,
    preserve: ["align"],
  }),
  h2: blockTypeCommand({
    id: "h2",
    tool: "header",
    data: { level: 2 },
    sources: TEXT_BLOCKS,
    preserve: ["align"],
  }),
  center: blockFieldCommand({
    id: "center",
    field: "align",
    value: "center",
    defaultValue: "left",
    tools: TEXT_BLOCKS,
  }),
  left: blockFieldCommand({
    id: "left",
    field: "align",
    value: "left",
    defaultValue: "left",
    tools: TEXT_BLOCKS,
  }),
  bold: inlineCommand({ id: "bold", command: "bold" }),
  clear: inlineCommand({ id: "clear", command: "removeFormat", stateful: false }),
  link: linkCommand({ validateHref: (href) => /^https?:\/\//.test(href) }),
  divider: insertBlockCommand({ id: "divider", tool: "delimiter", followWith: "paragraph" }),
  ordered: blockTypeCommand({
    id: "ordered",
    tool: "list",
    data: { style: "ordered" },
    sources: TEXT_BLOCKS,
    preserve: ["align"],
    transfer: (source) => ({ items: [source.data.text] }),
  }),
};

let holder: HTMLElement;
let blocks: FakeBlock[];
type AnyMock = jest.Mock<(...args: any[]) => any>;
let editor: {
  blocks: Record<
    "getBlockByElement" | "getBlockIndex" | "getBlocksCount" | "update" | "convert" | "insert",
    AnyMock
  >;
  caret: { setToBlock: AnyMock };
};
let controller: ToolbarController;
let execCommand: jest.Mock<(command: string, ui?: boolean, value?: string) => boolean>;
let queryCommandState: jest.Mock<(command: string) => boolean>;

function addBlock(
  id: string,
  name: string,
  data: Record<string, unknown>,
  html: string,
): FakeBlock {
  const element = document.createElement("div");
  element.innerHTML = `<div contenteditable="true">${html}</div>`;
  holder.append(element);
  const block = {
    id,
    name,
    data,
    element,
    save: jest.fn(async () => ({ id, tool: name, data: block.data, time: 0 })),
    dispatchChange: jest.fn(),
  } as Omit<FakeBlock, "api"> as FakeBlock;
  block.api = {
    id,
    name,
    holder: element,
    save: block.save,
    dispatchChange: block.dispatchChange,
  } as unknown as BlockAPI;
  blocks.push(block);
  return block;
}

function select(node: Node, start: number, end = start, endNode: Node = node) {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(endNode, end);
  const selection = document.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

function textOf(block: FakeBlock): Text {
  return block.element.querySelector("[contenteditable]")!.firstChild as Text;
}

/** Waits for the blocks' save() and the deferred refresh() after the MutationObserver. */
async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function createController(options: { onMutation?: (mutation: Promise<void>) => void } = {}) {
  controller = createToolbarController({
    editor: editor as unknown as ToolbarEditor,
    holder,
    commands: Object.values(commands),
    onMutation: options.onMutation,
  });
  return controller;
}

function state(id: keyof typeof commands) {
  return controller.getState().commands[id];
}

beforeEach(() => {
  document.body.innerHTML = "";
  holder = document.createElement("div");
  document.body.append(holder);
  blocks = [];
  const find = (id: string) => blocks.find((block) => block.id === id);
  editor = {
    blocks: {
      getBlockByElement: jest.fn(
        (element: HTMLElement) => blocks.find((block) => block.element.contains(element))?.api,
      ),
      getBlockIndex: jest.fn((id: string) => blocks.findIndex((block) => block.id === id)),
      getBlocksCount: jest.fn(() => blocks.length),
      update: jest.fn(async (id: string, data: Record<string, unknown>) => {
        const block = find(id)!;
        block.data = { ...block.data, ...data };
        return block.api;
      }),
      convert: jest.fn(async (id: string) => find(id)!.api),
      insert: jest.fn((tool: string) => ({ id: `new-${tool}` }) as BlockAPI),
    },
    caret: { setToBlock: jest.fn() },
  };
  execCommand = jest.fn(() => true);
  queryCommandState = jest.fn(() => false);
  Object.assign(document, { execCommand, queryCommandState });
});

afterEach(() => {
  controller?.destroy();
});

describe("createToolbarController", () => {
  it("disables block and inline commands without a selection in the editor", () => {
    addBlock("p1", "paragraph", { text: "hello", align: "left" }, "hello");
    createController();

    expect(controller.getState().hasSelection).toBe(false);
    expect(state("h2").enabled).toBe(false);
    expect(state("bold").enabled).toBe(false);
    expect(state("divider").enabled).toBe(true);
  });

  it("derives block state from saved data instead of plugin markup", async () => {
    const header = addBlock("h", "header", { text: "Title", level: 2, align: "center" }, "Title");
    createController();

    select(textOf(header), 1);
    controller.refresh();
    await flush();

    expect(state("h2")).toEqual({ enabled: true, active: true, value: null });
    expect(state("paragraph").active).toBe(false);
    expect(state("center").active).toBe(true);
    expect(state("left").active).toBe(false);
  });

  it("treats a missing field as its default value", async () => {
    const paragraph = addBlock("p1", "paragraph", { text: "hello" }, "hello");
    createController();

    select(textOf(paragraph), 0);
    controller.refresh();
    await flush();

    expect(state("left").active).toBe(true);
    expect(state("center").active).toBe(false);
  });

  it("disables block commands for tools that cannot be converted", async () => {
    const delimiter = addBlock("d", "delimiter", {}, "*");
    createController();

    select(textOf(delimiter), 0);
    controller.refresh();
    await flush();

    expect(state("h2").enabled).toBe(false);
    expect(state("center").enabled).toBe(false);
  });

  it("disables block commands for a selection spanning several blocks", async () => {
    const first = addBlock("p1", "paragraph", { text: "one" }, "one");
    const second = addBlock("p2", "paragraph", { text: "two" }, "two");
    createController();

    select(textOf(first), 0, 2, textOf(second));
    controller.refresh();
    await flush();

    expect(controller.getState().hasSelection).toBe(true);
    expect(state("h2").enabled).toBe(false);
    expect(state("bold").enabled).toBe(false);
  });

  it("caches saved data until the editor DOM changes", async () => {
    const paragraph = addBlock("p1", "paragraph", { text: "hello" }, "hello");
    createController();

    select(textOf(paragraph), 0);
    controller.refresh();
    await flush();
    select(textOf(paragraph), 3);
    controller.refresh();
    await flush();
    expect(paragraph.save).toHaveBeenCalledTimes(1);

    paragraph.data = { text: "hello", align: "center" };
    textOf(paragraph).appendData("!");
    await flush();

    expect(paragraph.save).toHaveBeenCalledTimes(2);
    expect(state("center").active).toBe(true);
  });

  it("keeps the last selection while focus is inside a registered surface", async () => {
    const paragraph = addBlock("p1", "paragraph", { text: "hello" }, "hello");
    const panel = document.createElement("div");
    panel.innerHTML = "<button>B</button>";
    document.body.append(panel);
    createController();
    controller.addSurface(panel);

    select(textOf(paragraph), 0, 5);
    controller.refresh();
    await flush();
    panel.querySelector("button")!.focus();
    select(panel, 0);
    controller.refresh();

    expect(controller.getState().hasSelection).toBe(true);
    expect(state("bold").enabled).toBe(true);
  });

  it("keeps the selection while held and refreshes on release", async () => {
    const paragraph = addBlock("p1", "paragraph", { text: "hello" }, "hello");
    createController();

    select(textOf(paragraph), 0, 5);
    controller.refresh();
    await flush();
    const release = controller.hold();
    select(document.body, 0);
    controller.refresh();
    expect(controller.getState().hasSelection).toBe(true);

    release();
    release();
    expect(controller.getState().hasSelection).toBe(false);
  });

  it("does not notify subscribers when the state is unchanged", async () => {
    const paragraph = addBlock("p1", "paragraph", { text: "hello" }, "hello");
    createController();
    select(textOf(paragraph), 0);
    controller.refresh();
    await flush();
    const listener = jest.fn();
    controller.subscribe(listener);

    select(textOf(paragraph), 2);
    controller.refresh();
    await flush();

    expect(listener).not.toHaveBeenCalled();
  });

  it("rejects duplicate and unregistered commands", async () => {
    expect(() =>
      createToolbarController({
        editor: editor as unknown as ToolbarEditor,
        holder,
        commands: [commands.bold, commands.bold],
      }),
    ).toThrow('Duplicate toolbar command "bold"');
    createController();
    const foreign: ToolbarCommand = { id: "foreign", isEnabled: () => true, run: () => undefined };
    await expect(controller.run(foreign)).rejects.toThrow(
      'Toolbar command "foreign" is not registered',
    );
  });

  it("stops listening after destroy", async () => {
    const paragraph = addBlock("p1", "paragraph", { text: "hello" }, "hello");
    createController();
    const listener = jest.fn();
    controller.subscribe(listener);
    controller.destroy();

    select(textOf(paragraph), 0);
    document.dispatchEvent(new Event("selectionchange"));
    textOf(paragraph).appendData("!");
    await flush();

    expect(listener).not.toHaveBeenCalled();
    expect(paragraph.save).not.toHaveBeenCalled();
  });
});

describe("controller.run", () => {
  async function focusParagraph(
    data: Record<string, unknown> = { text: "hello world", align: "right" },
  ) {
    const paragraph = addBlock("p1", "paragraph", data, "hello world");
    select(textOf(paragraph), 0, 5);
    controller.refresh();
    await flush();
    return paragraph;
  }

  it("registers the mutation before the command changes the document", async () => {
    const order: string[] = [];
    createController({
      onMutation: (mutation) => {
        order.push("registered");
        void mutation.then(() => order.push("settled"));
      },
    });
    editor.blocks.convert.mockImplementation(async (id: string) => {
      order.push("convert");
      return blocks.find((block) => block.id === id)!.api;
    });
    await focusParagraph();

    await controller.run(commands.h2);
    await flush();

    expect(order).toEqual(["registered", "convert", "settled"]);
  });

  it("converts the block preserving the configured fields", async () => {
    createController();
    await focusParagraph();

    await expect(controller.run(commands.h2)).resolves.toBe(true);

    expect(editor.blocks.convert).toHaveBeenCalledWith("p1", "header", {
      align: "right",
      level: 2,
    });
    expect(editor.caret.setToBlock).toHaveBeenCalledWith(blocks[0]!.api, "end");
  });

  it("transfers content from data saved at run time", async () => {
    createController();
    const paragraph = await focusParagraph();
    paragraph.data = { text: "hello <b>world</b>!", align: "right" };

    await controller.run(commands.ordered);

    expect(editor.blocks.convert).toHaveBeenCalledWith("p1", "list", {
      align: "right",
      items: ["hello <b>world</b>!"],
      style: "ordered",
    });
  });

  it("updates the variant in place when the tool is unchanged", async () => {
    createController();
    const header = addBlock("h", "header", { text: "Title", level: 3 }, "Title");
    select(textOf(header), 0);
    controller.refresh();
    await flush();

    await controller.run(commands.h2);

    expect(editor.blocks.update).toHaveBeenCalledWith("h", { level: 2 });
    expect(editor.blocks.convert).not.toHaveBeenCalled();
  });

  it("sets a block field", async () => {
    createController();
    await focusParagraph();

    await controller.run(commands.center);

    expect(editor.blocks.update).toHaveBeenCalledWith("p1", { align: "center" });
  });

  it("restores the selection and reports the change to Editor.js for inline commands", async () => {
    createController();
    const paragraph = await focusParagraph();
    let selected = "";
    execCommand.mockImplementation(() => {
      selected = document.getSelection()!.toString();
      return true;
    });
    select(document.body, 0);

    await controller.run(commands.bold);

    expect(execCommand).toHaveBeenCalledWith("bold", false, undefined);
    expect(selected).toBe("hello");
    expect(paragraph.dispatchChange).toHaveBeenCalled();
  });

  it("reads inline state only for stateful commands", async () => {
    queryCommandState.mockReturnValue(true);
    createController();
    await focusParagraph();

    expect(state("bold").active).toBe(true);
    expect(state("clear").active).toBe(false);
  });

  it("ignores a second command while the first one is running", async () => {
    let finish!: () => void;
    editor.blocks.convert.mockImplementation(
      () => new Promise((resolve) => (finish = () => resolve(blocks[0]!.api))),
    );
    createController();
    await focusParagraph();

    const first = controller.run(commands.h2);
    expect(controller.getState().busy).toBe(true);
    expect(state("center").enabled).toBe(false);
    await expect(controller.run(commands.center)).resolves.toBe(false);

    await flush();
    finish();
    await expect(first).resolves.toBe(true);
    expect(controller.getState().busy).toBe(false);
    expect(editor.blocks.update).not.toHaveBeenCalled();
  });

  it("exposes a failure and still settles the mutation", async () => {
    const failure = new Error("convert failed");
    editor.blocks.convert.mockRejectedValue(failure);
    const mutations: Promise<void>[] = [];
    createController({ onMutation: (mutation) => mutations.push(mutation) });
    await focusParagraph();

    await expect(controller.run(commands.h2)).resolves.toBe(false);

    expect(controller.getState().error).toBe(failure);
    await expect(mutations[0]).resolves.toBeUndefined();
    await controller.run(commands.center);
    expect(controller.getState().error).toBeNull();
  });

  it("does not run a disabled command", async () => {
    createController();

    await expect(controller.run(commands.bold)).resolves.toBe(false);
    expect(execCommand).not.toHaveBeenCalled();
  });

  it("inserts a block after the current one and focuses the follow-up block", async () => {
    createController();
    addBlock("p0", "paragraph", { text: "first" }, "first");
    await focusParagraph();

    await controller.run(commands.divider);

    expect(editor.blocks.insert).toHaveBeenNthCalledWith(1, "delimiter", {}, undefined, 2, false);
    expect(editor.blocks.insert).toHaveBeenNthCalledWith(2, "paragraph", {}, undefined, 3, true);
    expect(editor.caret.setToBlock).toHaveBeenCalledWith({ id: "new-paragraph" }, "start");
  });

  it("appends a block when nothing is selected", async () => {
    createController();
    addBlock("p0", "paragraph", { text: "first" }, "first");

    await controller.run(commands.divider);

    expect(editor.blocks.insert).toHaveBeenNthCalledWith(1, "delimiter", {}, undefined, 1, false);
  });
});

describe("linkCommand", () => {
  async function focusLink() {
    const paragraph = addBlock(
      "p1",
      "paragraph",
      { text: "" },
      'see <a href="https://a.test">docs</a>',
    );
    const link = paragraph.element.querySelector("a")!;
    select(link.firstChild!, 1);
    controller.refresh();
    await flush();
    return link;
  }

  it("is enabled for a collapsed caret only inside a link", async () => {
    createController();
    const paragraph = addBlock("p1", "paragraph", { text: "plain" }, "plain");
    select(textOf(paragraph), 2);
    controller.refresh();
    await flush();
    expect(state("link").enabled).toBe(false);

    select(textOf(paragraph), 0, 3);
    controller.refresh();
    await flush();
    expect(state("link")).toEqual({ enabled: true, active: false, value: null });
  });

  it("exposes the current address and replaces the whole link", async () => {
    createController();
    const link = await focusLink();
    expect(state("link")).toEqual({ enabled: true, active: true, value: "https://a.test" });
    let selected = "";
    execCommand.mockImplementation(() => {
      selected = document.getSelection()!.toString();
      return true;
    });

    await controller.run(commands.link, "  https://b.test ");

    expect(execCommand).toHaveBeenCalledWith("createLink", false, "https://b.test");
    expect(selected).toBe(link.textContent);
  });

  it("removes the link for a null address", async () => {
    createController();
    await focusLink();

    await controller.run(commands.link, null);

    expect(execCommand).toHaveBeenCalledWith("unlink", false, undefined);
  });

  it("rejects an address that fails validation", async () => {
    createController();
    await focusLink();

    await expect(controller.run(commands.link, "javascript:alert(1)")).resolves.toBe(false);

    expect(controller.getState().error).toBeInstanceOf(InvalidHrefError);
    expect(execCommand).not.toHaveBeenCalled();
  });
});
