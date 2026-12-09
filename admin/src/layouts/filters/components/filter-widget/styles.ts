import { createStyles } from "antd-style";

/** Number of filter list rows visible without scrolling. */
const VISIBLE_ROWS = 10;
const OPERATOR_FONT = "var(--font-ubuntu-mono), monospace";

/** Display of an empty or unselected filter value. */
export const EMPTY_VALUE_PLACEHOLDER = '""';

/**
 * Fields inside the filter bar without their own focus outline: focus is shown by the token and the container.
 * Passed to `styles.root` so that focus stays on the token and the container.
 */
export const fieldRootStyle = { outline: "none", paddingInline: 2 } as const;

export const useStyles = createStyles(({ css, token, isDarkMode }) => {
  // Rows are separated by a 1px border.
  const listMaxHeight = `min(${token.controlHeight * VISIBLE_ROWS + VISIBLE_ROWS - 1}px, calc(100dvh - 200px))`;
  const tokenHeight = token.controlHeight - 2;
  const fieldCss = (activeBg: string) => css`
    border-radius: ${token.borderRadiusSM}px;
    transition: background-color ${token.motionDurationMid};

    /* A field selected with arrows (focus on the wrapper) is highlighted the same way as on hover. */
    &:is(:hover, :focus-within),
    [data-filter-field]:focus & {
      background-color: ${activeBg};
    }

    /* The \`""\` hint marks an empty value; while typing, only the cursor remains. */
    &:focus::placeholder,
    & input:focus::placeholder {
      color: transparent;
    }
  `;
  const autoWidthInput = css`
    field-sizing: content;
    width: auto;
    min-width: 16px;

    @supports not (field-sizing: content) {
      width: 12ch;
    }
  `;

  return {
    widgetContainer: css`
      align-items: center;
      background-color: ${token.colorBgContainer};
      border: 1px solid ${token.colorBorder};
      border-radius: ${token.borderRadius}px;
      box-sizing: border-box;
      cursor: text;
      display: flex;
      flex-wrap: wrap;
      gap: ${token.paddingXXS}px;
      min-height: ${token.controlHeightLG}px;
      padding: 3px;
      transition: border-color ${token.motionDurationMid};
      width: 100%;

      &:has([data-filter-query-input]:focus) {
        border-color: ${token.colorText};
      }

      &[data-invalid="true"] {
        border-color: ${token.colorError};
      }
    `,

    error: css`
      flex: 0 1 auto;
      padding-inline: ${token.paddingXS}px;
    `,

    /** AND / OR connective: arrow focus is highlighted with a background, like hover, without a focus ring. */
    linkButton: css`
      color: ${token.colorTextSecondary};
      flex-shrink: 0;
      padding-inline: ${token.paddingXXS}px;
      text-transform: uppercase;

      &&& {
        outline: none;
      }

      &&&:focus {
        background-color: ${token.colorFillTertiary};
      }
    `,

    searchIcon: css`
      box-sizing: content-box;
      color: ${token.colorTextSecondary};
      flex-shrink: 0;
      font-size: ${token.fontSizeLG}px;
      padding-inline: ${token.paddingXS}px;
    `,

    searchInput: css`
      flex: 1 1 0;
      min-width: 200px;
      width: 0;
    `,

    rawSearchInput: css`
      ${autoWidthInput};
      flex: none;
      height: ${tokenHeight}px;
      max-width: 100%;
    `,

    autoWidthInput,

    filterColumns: css`
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
      max-height: ${listMaxHeight};
      min-height: ${token.controlHeight * 5}px;
    `,

    list: css`
      max-height: ${listMaxHeight};
      min-height: 0;
      overflow-y: auto;
    `,

    filterList: css`
      padding-inline-end: ${token.paddingXS}px;
    `,

    filterDescription: css`
      border-inline-start: 1px solid ${token.colorBorderSecondary};
      display: flex;
      flex-direction: column;
      gap: ${token.paddingXXS}px;
      overflow-wrap: anywhere;
      overflow-y: auto;
      padding: ${token.paddingXS}px ${token.padding}px;
    `,

    descriptionBody: css`
      margin-top: ${token.marginSM}px;
    `,

    descriptionText: css`
      display: block;
      margin-top: ${token.marginXS}px;
    `,

    autocomplete: css`
      width: min(360px, calc(100vw - 32px));
    `,

    footerDivider: css`
      margin-block: ${token.marginXS}px;
    `,

    footer: css`
      display: flex;
      padding: ${token.paddingXXS}px ${token.paddingXS}px;
    `,

    row: css`
      align-items: center;
      box-sizing: border-box;
      cursor: pointer;
      display: flex;
      gap: ${token.paddingXS}px;
      height: ${token.controlHeight}px;
      overflow: hidden;
      padding: ${token.paddingXXS}px ${token.paddingXS}px;

      & + & {
        border-top: 1px solid ${token.colorSplit};
      }

      &:hover,
      &[data-active="true"] {
        background-color: ${token.colorBgLayout};
      }

      &[aria-disabled="true"] {
        cursor: default;
        opacity: 0.6;
      }
    `,

    rowLabel: css`
      flex: 1;
      min-width: 0;
    `,

    typeColor: css`
      &[data-filter-type="String"] {
        color: ${isDarkMode ? token.orange5 : token.orange7};
      }
      &[data-filter-type="Number"] {
        color: ${isDarkMode ? token.pink5 : token.pink7};
      }
      &[data-filter-type="Date"] {
        color: ${isDarkMode ? token.blue5 : token.blue7};
      }
      &[data-filter-type="Boolean"] {
        color: ${isDarkMode ? token.green5 : token.green7};
      }
      &[data-filter-type="Enum"] {
        color: ${isDarkMode ? token.gold5 : token.gold7};
      }
      &[data-filter-type="Relation"] {
        color: ${isDarkMode ? token.purple5 : token.purple6};
      }
      &[data-filter-type="Translatable"] {
        color: ${isDarkMode ? token.lime5 : token.lime8};
      }
      &[data-filter-type="Locale"] {
        color: ${isDarkMode ? token.cyan5 : token.cyan7};
      }
    `,

    rowType: css`
      flex-shrink: 0;
      margin-inline-start: auto;
      text-align: end;
    `,

    descriptionType: css`
      align-self: flex-start;
    `,

    token: css`
      align-items: center;
      background-color: ${token.colorBgContainer};
      border: 0.5px solid ${token.colorTextQuaternary};
      border-radius: ${token.borderRadius}px;
      box-sizing: border-box;
      cursor: default;
      display: flex;
      flex-shrink: 0;
      height: ${token.controlHeight}px;
      outline: none;
      overflow: hidden;

      &:focus {
        border-color: ${token.colorText};
      }
    `,

    tokenLabel: css`
      align-items: center;
      display: flex;
      height: ${tokenHeight}px;
      padding-inline-start: ${token.paddingXXS}px;
    `,

    tokenOperator: css`
      align-items: center;
      display: flex;
      height: ${tokenHeight}px;
      padding-inline-start: ${token.paddingXXS}px;
    `,

    /** On the right, the same offset from the token edge as on the left of the filter field. */
    tokenValue: css`
      align-items: center;
      display: flex;
      height: ${tokenHeight}px;
      padding-inline: ${token.paddingXXS}px;

      & [data-filter-editable-value],
      & [data-filter-editable-value] input {
        cursor: pointer;
      }
    `,

    /**
     * The operator is always gray: antd button states (hover, active) color the text and border with
     * `colorPrimaryHover`. Hover and focus are shown with a background, as for the filter field, without a focus ring.
     */
    operatorButton: css`
      &&& {
        border-color: ${token.colorBorder};
        color: ${token.colorText};
        font-weight: 400;
        min-width: ${token.controlHeightSM}px;
        outline: none;
      }

      &&&[data-filter-stop]:is(:hover, :focus, :active) {
        background-color: ${token.colorFillTertiary};
      }
    `,

    operatorMenu: css`
      min-width: 160px;
    `,

    optionsMenu: css`
      max-height: ${listMaxHeight};
      min-width: 200px;
      overflow-y: auto;
    `,

    optionsTrigger: css`
      display: inline-flex;
    `,

    symbolicOperator: css`
      font-family: ${OPERATOR_FONT};
    `,

    /** Filter removal; arrow focus is highlighted with a background, like hover, without a focus ring. */
    removeButton: css`
      color: ${token.colorIcon};
      /* The spacing left and right of the button is equal: to the value and to the token edge. */
      margin-inline-start: ${token.paddingXXS}px;

      &:hover {
        color: ${token.colorText} !important;
      }

      &&& {
        outline: none;
      }

      &&&:focus {
        background-color: ${token.colorFillTertiary};
        color: ${token.colorText};
      }
    `,

    /** Text field wrapper as a cursor stop; it is not visible itself, the field inside is highlighted. */
    fieldStop: css`
      border-radius: ${token.borderRadiusSM}px;
      display: inline-flex;
      outline: none;
    `,

    /** Filter bar field (`variant="borderless"`): the background appears on hover and focus. */
    field: fieldCss(token.colorFillTertiary),

    /** The left part of the token opens the filter picker rather than positioning the cursor with the mouse. */
    keyField: css`
      cursor: pointer;

      & input {
        cursor: pointer;
      }
    `,

    /** Filter value field: background in the value color, like tags. */
    valueField: fieldCss(token.colorPrimaryBg),

    valueTrigger: css`
      align-items: center;
      color: ${token.colorPrimary};
      cursor: pointer;
      display: inline-flex;
      height: ${token.controlHeightSM}px;
      min-width: 16px;
      outline: none;
      padding-inline: 2px;
      white-space: nowrap;
    `,

    valueTag: css`
      align-items: center;
      border-radius: ${token.borderRadiusSM}px;
      box-sizing: border-box;
      color: ${token.colorPrimary};
      display: inline-flex;
      height: ${token.controlHeightSM}px;
      padding-inline: ${token.paddingXXS + 2}px;
      transition: background-color ${token.motionDurationMid};
      white-space: nowrap;

      &:is(:hover, :focus) {
        background-color: ${token.colorPrimaryBg};
        outline: none;
      }
    `,

    valueTags: css`
      align-items: center;
      display: inline-flex;
      gap: ${token.paddingXXS}px;
    `,

    valueSeparator: css`
      margin-inline: 2px;
      white-space: nowrap;
    `,
  };
});
