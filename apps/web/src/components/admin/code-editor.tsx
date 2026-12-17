"use client";

import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { indentWithTab } from "@codemirror/commands";
import { yaml } from "@codemirror/lang-yaml";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { lintGutter, setDiagnostics } from "@codemirror/lint";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { suggest } from "@vps/templates";
import { basicSetup } from "codemirror";
import { useEffect, useRef } from "react";
import type { TemplateProblem } from "@vps/types";

// colours are our tokens, so dark and light follow the page without the editor knowing
const theme = EditorView.theme({
  "&": { height: "560px", fontSize: "13px", color: "var(--paper)", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "20px" },
  ".cm-content": { caretColor: "var(--paper)" },
  ".cm-cursor": { borderLeftColor: "var(--paper)" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--dim)", borderRight: "1px solid var(--line)" },
  ".cm-activeLine": { backgroundColor: "color-mix(in oklab, var(--paper) 5%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--paper)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "color-mix(in oklab, var(--blueberry) 35%, transparent)",
  },
  ".cm-placeholder": { color: "var(--dim)" },
  ".cm-tooltip": { backgroundColor: "var(--ink)", border: "1px solid var(--line)", color: "var(--paper)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--yellow)", color: "var(--on)" },
  ".cm-completionDetail": { color: "inherit", opacity: ".65", fontStyle: "normal" },
  ".cm-completionIcon": { display: "none" },
  ".cm-diagnostic": { padding: "6px 10px" },
  ".cm-diagnostic-error": { borderLeft: "3px solid var(--bad)" },
  ".cm-diagnostic-warning": { borderLeft: "3px solid var(--warn)" },
  ".cm-panels": { backgroundColor: "var(--ink)", color: "var(--paper)", borderColor: "var(--line)" },
});

const colors = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.definition(tags.propertyName), tags.propertyName], color: "var(--info)" },
    { tag: [tags.string, tags.special(tags.string)], color: "var(--ok)" },
    { tag: tags.content, color: "var(--paper)" },
    { tag: tags.comment, color: "var(--dim)" },
    { tag: [tags.keyword, tags.typeName, tags.labelName], color: "var(--warn)" },
    { tag: [tags.punctuation, tags.separator, tags.meta], color: "var(--dim)" },
  ]),
);

function complete(context: CompletionContext) {
  const { length, options } = suggest(context.state.sliceDoc(0, context.pos));
  if (!options.length) return null;
  // on an empty line only when asked for (Ctrl+Space), so Enter keeps meaning "new line"
  if (!context.explicit && length === 0) return null;
  return { from: context.pos - length, options: options.map((o) => ({ label: o.label, apply: o.insert, detail: o.detail })), validFor: /^[\w${:.-]*$/ };
}

/** Enter after "key:" indents one step. The YAML parser cannot tell yet, because the block is still empty. */
function openBlock({ state, dispatch }: EditorView) {
  const { from, empty } = state.selection.main;
  const line = state.doc.lineAt(from);
  if (!empty || state.readOnly || from !== line.to || !/:\s*$/.test(line.text) || /^\s*#/.test(line.text)) return false;
  const insert = `\n${" ".repeat(line.text.search(/[^\s-]/) + 2)}`;
  dispatch(state.update({ changes: { from, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: "input" }));
  return true;
}

/** YAML editor for Compose templates: highlighting, indentation, suggestions and the checks marked on their lines. */
export default function CodeEditor({
  value,
  onChange,
  readOnly,
  problems,
  line,
}: {
  value: string;
  onChange: (text: string) => void;
  readOnly: boolean;
  problems: TemplateProblem[];
  /** jump to this line; a new object each time, so the same line can be asked for twice */
  line: { n: number } | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changed = useRef(onChange);
  useEffect(() => {
    changed.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        extensions: [
          Prec.high(keymap.of([{ key: "Enter", run: openBlock }])),
          basicSetup,
          keymap.of([indentWithTab]),
          indentUnit.of("  "),
          yaml(),
          theme,
          colors,
          lintGutter(),
          autocompletion({ override: [complete] }),
          placeholder("services:\n  app:\n    image: name:1.2.3\nx-app:\n  id: name"),
          EditorState.readOnly.of(readOnly),
          EditorView.contentAttributes.of({ "aria-label": "Template" }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) changed.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
  }, [readOnly]);

  // text set from outside (first load, a converted docker run command)
  useEffect(() => {
    const v = view.current!;
    if (v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value, readOnly]);

  useEffect(() => {
    const v = view.current!;
    const marks = problems.flatMap((p) => {
      if (!p.line || p.line > v.state.doc.lines) return [];
      const at = v.state.doc.line(p.line);
      return [{ from: at.from, to: at.to, severity: p.level === "error" ? ("error" as const) : ("warning" as const), message: p.message }];
    });
    v.dispatch(setDiagnostics(v.state, marks));
  }, [problems, value, readOnly]);

  useEffect(() => {
    const v = view.current!;
    if (!line || line.n > v.state.doc.lines) return;
    const at = v.state.doc.line(line.n);
    v.dispatch({ selection: { anchor: at.from, head: at.to }, effects: EditorView.scrollIntoView(at.from, { y: "center" }) });
    v.focus();
  }, [line]);

  return <div ref={host} className="min-w-0" />;
}
