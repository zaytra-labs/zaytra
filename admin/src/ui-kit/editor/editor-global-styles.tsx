"use client";

import { createGlobalStyle } from "antd-style";

export const EditorGlobalStyles = createGlobalStyle`
  /* EditorJS base styles */
  .codex-editor {
    color: var(--ant-color-text);
  }

  .codex-editor * {
    font-family: inherit !important;
  }

  /* Placeholder */
  .ce-paragraph[data-placeholder]:empty::before {
    color: var(--ant-color-text-placeholder) !important;
  }

  /* Block content */
  .codex-editor .ce-block__content {
    width: calc(100% - 12px);
    max-width: calc(100% - 12px);
    margin: 0 0 0 12px;
    padding-inline: 0;
    color: var(--ant-color-text);
  }

  /* Headers */
  .ce-header {
    color: var(--ant-color-text) !important;
  }

  .codex-editor .ce-toolbar__plus {
    display: none !important;
  }

  .codex-editor .ce-toolbar__content {
    max-width: none;
    margin: 0;
  }

  .codex-editor .ce-toolbar__actions {
    left: -10px;
    right: auto !important;
    padding-right: 0;
  }

  /* Block settings button */
  .ce-toolbar__settings-btn {
    width: 16px !important;
    padding-inline: 0;
    margin-left: 0;
    color: var(--ant-color-text-secondary) !important;
    background-color: var(--ant-color-bg-container) !important;

    svg {
      width: 16px;

      path {
        stroke-width: 3.6;
      }

      path:nth-child(1) {
        transform: translate(-0.75px, -1.5px);
      }

      path:nth-child(2) {
        transform: translate(0.75px, -1.5px);
      }

      path:nth-child(3) {
        transform: translateX(-0.75px);
      }

      path:nth-child(4) {
        transform: translateX(0.75px);
      }

      path:nth-child(5) {
        transform: translate(-0.75px, 1.5px);
      }

      path:nth-child(6) {
        transform: translate(0.75px, 1.5px);
      }
    }

    &:hover {
      background-color: var(--ant-color-fill-tertiary) !important;
      color: var(--ant-color-text) !important;
    }
  }

  /* Delimiter */
  .ce-delimiter::before {
    color: var(--ant-color-text-disabled) !important;
  }

  /* List */
  .codex-editor .cdx-list {
    padding-inline: 0;
  }

  .cdx-list__item {
    color: var(--ant-color-text);
  }

  /* Links */
  .codex-editor a {
    color: var(--ant-color-link);
  }

  /* Block selection highlight */
  .ce-block--selected .ce-block__content {
    background-color: var(--ant-color-primary-bg) !important;
  }

  /* EditorJS Popover */
  .ce-popover {}

  .ce-popover__container {
    background-color: var(--ant-color-bg-elevated) !important;
    border: none !important;
  }

  .ce-popover__items {
    background-color: var(--ant-color-bg-elevated) !important;
  }

  .ce-popover-item {
    color: var(--ant-color-text) !important;

    &:hover {
      background-color: var(--ant-color-fill-tertiary) !important;
    }
  }

  .ce-popover-item__icon {
    background-color: var(--ant-color-fill-secondary) !important;
    color: var(--ant-color-text) !important;
  }

  .ce-popover-item__title {
    color: var(--ant-color-text) !important;
  }

  .ce-popover-item__secondary-title {
    color: var(--ant-color-text-secondary) !important;
  }

  .ce-popover-item--focused {
    background-color: var(--ant-color-fill-secondary) !important;
  }

  /* Popover search/filter */
  .ce-popover__search,
  .ce-popover-search {
    background-color: var(--ant-color-bg-container) !important;
  }

  .ce-popover__search input,
  .ce-popover-search__input {
    background-color: var(--ant-color-bg-container) !important;
    color: var(--ant-color-text) !important;

    &::placeholder {
      color: var(--ant-color-text-placeholder) !important;
    }
  }

  .ce-popover-search__icon {
    color: var(--ant-color-text-secondary) !important;
  }

  /* Popover header */
  .ce-popover-header {
    background-color: var(--ant-color-bg-elevated) !important;
  }

  /* Separators */
  .ce-popover-item-separator .ce-popover-item-separator__line {
    background-color: var(--ant-color-border-secondary) !important;
  }

  /* Inline toolbar */
  .ce-inline-toolbar {
    background-color: var(--ant-color-bg-elevated) !important;
    box-shadow: var(--ant-box-shadow-secondary) !important;
  }

  .ce-inline-toolbar__dropdown {
    background-color: var(--ant-color-bg-elevated) !important;
  }

  .ce-inline-tool {
    color: var(--ant-color-text) !important;

    &:hover {
      background-color: var(--ant-color-fill-tertiary) !important;
    }
  }

  .ce-inline-tool--active {
    color: var(--ant-color-primary) !important;
  }

  .ce-inline-tool-input {
    background-color: var(--ant-color-bg-container) !important;
    color: var(--ant-color-text) !important;
  }

  /* Conversion toolbar */
  .ce-conversion-toolbar {
    background-color: var(--ant-color-bg-elevated) !important;
    box-shadow: var(--ant-box-shadow-secondary) !important;
  }

  .ce-conversion-tool {
    color: var(--ant-color-text) !important;

    &:hover {
      background-color: var(--ant-color-fill-tertiary) !important;
    }
  }

  .ce-conversion-tool__icon {
    background-color: var(--ant-color-fill-secondary) !important;
  }

  .ce-toolbox__button {
    color: var(--ant-color-text) !important;

    &:hover {
      background-color: var(--ant-color-fill-tertiary) !important;
    }
  }

  .ce-settings__button,
  .cdx-settings-button {
    color: var(--ant-color-text) !important;

    &:hover {
      background-color: var(--ant-color-fill-tertiary) !important;
    }
  }

  .cdx-settings-button--active {
    color: var(--ant-color-primary) !important;
  }
`;
