export function editQuotedRawSearch(
  _value: string,
  editedInput: string,
  selectionStart: number,
  selectionEnd: number,
) {
  // The quotes are only token decoration. While editing, the user may erase
  // either of them; the search state receives the text without the remaining outer quotes.
  const nextValue = editedInput.replace(/^"/, "").replace(/"$/, "");
  return {
    value: nextValue,
    selectionStart,
    selectionEnd,
  };
}
