const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const path = require("node:path");

// Exercise the component handlers offline using a small hook and RPC stub.
function load(file, mocks = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function("exports", "require", outputText)(exports, name => mocks[name] ?? require(name));
  return exports;
}

const draft = { id: "a", title: "Buku", price: 9, category: "Teknologi", status: "draft",
  draft_delete_eligible: true, created_at: "2026-01-01", cover_path: null };

function setup(file, result) {
  let index = 0;
  const slots = [], calls = [], effects = [];
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], value => { slots[i] = typeof value === "function" ? value(slots[i]) : value; }];
    },
    useRef: current => react.useState({ current })[0],
    useMemo: fn => fn(),
    useEffect: fn => effects.push(fn),
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
    from: () => client, select: () => client, eq: () => client,
    order: async () => ({ data: [draft, { ...draft, id: "b", status: "pending" }] }),
    async rpc(name, args) {
      if (name.startsWith("get_")) return { data: [] };
      calls.push([name, args]);
      return result;
    },
  };
  const component = load(file, {
    react, "@/lib/supabase/client": { createClient: () => client },
    "@/lib/ebook-draft": load("lib/ebook-draft.ts"),
    "next/link": {}, "lucide-react": {}, "./SellerEarningsSummary": {},
  }).default;
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    return node?.props ? [node.props, ...nodes(node.props.children)] : [];
  }
  return { calls, effects, render() { index = 0; return nodes(component({ draft })); } };
}

for (const result of [{ data: "a" }, { data: "b" }, { data: null }, { error: { code: "42501" } }]) {
  const ok = result.data === "a";
  test("Edit " + JSON.stringify(result), async () => {
    const ui = setup("app/penjual/ebook/[ebookId]/edit/EditEbookForm.tsx", result);
    const submit = ui.render().find(p => p.onSubmit).onSubmit;
    await Promise.all([1, 2].map(() => submit({ preventDefault() {} })));
    assert.deepEqual(ui.calls, [["edit_ebook_draft", {
      p_ebook_id: "a", p_title: "Buku", p_description: "", p_category: "Teknologi", p_price: "9",
    }]]);
    assert.ok(ui.render().some(p => p.role === (ok ? "status" : "alert")));
  });
  test("Padam " + JSON.stringify(result), async () => {
    const ui = setup("components/seller/SellerDashboard.tsx", result);
    ui.render();
    ui.effects.forEach(fn => fn());
    await new Promise(resolve => setImmediate(resolve));
    const rows = ui.render();
    assert.deepEqual(rows.filter(p => p.children === "Edit").map(p => p.href), ["/penjual/ebook/a/edit"]);
    const buttons = rows.filter(p => p.children === "Padam");
    assert.equal(buttons.length, 1);
    buttons[0].onClick();
    assert.equal(ui.calls.length, 0);
    const confirm = ui.render().find(p => p.children === "Padam Draf").onClick;
    await Promise.all([confirm(), confirm()]);
    assert.deepEqual(ui.calls, [["delete_ebook_draft", { p_ebook_id: "a" }]]);
    assert.equal(ui.render().some(p => p.children === "Padam"), !ok);
  });
}
