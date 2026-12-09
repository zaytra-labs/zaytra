/** A click on an editable filter field activates it without choosing a position inside the text. */
export function moveCaretToEnd(input: HTMLInputElement) {
  const end = input.value.length;
  input.setSelectionRange(end, end);
}
