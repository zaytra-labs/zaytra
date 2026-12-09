// @vitest-environment jsdom
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Checkbox, Flex, Input, Radio, Space, Typography } from "antd";
import { FormattedMessage, IntlProvider } from "react-intl";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it } from "vitest";
import { RhfField } from "@/ui-kit/rhf-field";
import { FormField } from "./form-field";

function render(children: ReactNode) {
  document.body.innerHTML = renderToStaticMarkup(
    <IntlProvider locale="en" messages={{ caption: "Open in a new tab", hint: "Field hint" }}>
      {children}
    </IntlProvider>,
  );
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Form field labels and identifiers", () => {
  it("keeps the checkbox label translation and assigns the ID to the control itself", () => {
    render(
      <FormField required error="Please confirm">
        <Checkbox>
          <FormattedMessage id="caption" />
        </Checkbox>
      </FormField>,
    );
    const input = document.querySelector("input")!;
    expect(document.querySelector(".ant-checkbox-wrapper")!.textContent).toBe("Open in a new tab");
    expect(document.body.textContent).not.toContain("form-field-");
    expect(input.id).toMatch(/^form-field-/);
    expect(input.getAttribute("aria-required")).toBe("true");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(`${input.id}-description`);
  });

  it("keeps the radio button label via the RhfField render function", () => {
    function Field() {
      const { control } = useForm({ defaultValues: { accepted: false } });
      return (
        <RhfField control={control} name="accepted">
          {({ field }) => (
            <Radio checked={field.value} onChange={field.onChange}>
              <FormattedMessage id="caption" />
            </Radio>
          )}
        </RhfField>
      );
    }
    render(<Field />);
    expect(document.querySelector(".ant-radio-wrapper")!.textContent).toBe("Open in a new tab");
    expect(document.querySelector("input")!.id).toMatch(/^form-field-/);
    expect(document.body.textContent).not.toContain("form-field-");
  });

  it("links the label to the field inside containers while keeping the explanation", () => {
    render(
      <FormField label={<FormattedMessage id="caption" />} help="Description">
        <Flex>
          <Typography.Text>
            <FormattedMessage id="hint" />
          </Typography.Text>
          <div>
            <Space.Compact>
              <Input aria-describedby="existing-description" />
            </Space.Compact>
          </div>
        </Flex>
      </FormField>,
    );
    const input = document.querySelector("input")!;
    expect(document.querySelector(".ant-form-item-label label")!.getAttribute("for")).toBe(
      input.id,
    );
    expect(document.body.textContent).toContain("Field hint");
    expect(document.body.textContent).not.toContain("form-field-");
    expect(input.getAttribute("aria-describedby")).toBe(
      `existing-description ${input.id}-description`,
    );
  });

  it("keeps the option text and the explicitly chosen controlId", () => {
    render(
      <FormField label="Language" controlId="language">
        <div>
          <Input id="other" />
          <select id="language">
            <option value="en">English</option>
          </select>
        </div>
      </FormField>,
    );
    expect(document.querySelector("input")!.id).toBe("other");
    expect(document.querySelector("select")!.id).toBe("language");
    expect(document.querySelector("option")!.textContent).toBe("English");
    expect(document.querySelector(".ant-form-item-label label")!.getAttribute("for")).toBe(
      "language",
    );
  });
});
