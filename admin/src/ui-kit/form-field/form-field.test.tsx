// @vitest-environment jsdom
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormattedMessage, IntlProvider } from "react-intl";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it } from "vitest";
import { RhfField } from "@/ui-kit/rhf-field";
import { FormField } from "./form-field";
import { Checkbox, Input, Label, Text } from "zaytra/admin";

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
        <div className="flex items-center gap-2">
          <Checkbox />
          <Label>
            <FormattedMessage id="caption" />
          </Label>
        </div>
      </FormField>,
    );
    const control = document.querySelector('[role="checkbox"]')!;
    expect(document.querySelector('[data-slot="label"]')!.textContent).toBe("Open in a new tab");
    expect(document.body.textContent).not.toContain("form-field-");
    expect(control.id).toMatch(/^form-field-/);
    expect(control.getAttribute("aria-required")).toBe("true");
    expect(control.getAttribute("aria-invalid")).toBe("true");
    expect(control.getAttribute("aria-describedby")).toBe(`${control.id}-description`);
  });

  it("keeps the control label via the RhfField render function", () => {
    function Field() {
      const { control } = useForm({ defaultValues: { accepted: false } });
      return (
        <RhfField control={control} name="accepted">
          {({ field }) => (
            <div className="flex items-center gap-2">
              <Checkbox checked={field.value} onCheckedChange={field.onChange} />
              <Label>
                <FormattedMessage id="caption" />
              </Label>
            </div>
          )}
        </RhfField>
      );
    }
    render(<Field />);
    expect(document.querySelector('[data-slot="label"]')!.textContent).toBe("Open in a new tab");
    expect(document.querySelector('[role="checkbox"]')!.id).toMatch(/^form-field-/);
    expect(document.body.textContent).not.toContain("form-field-");
  });

  it("links the label to the field inside containers while keeping the explanation", () => {
    render(
      <FormField label={<FormattedMessage id="caption" />} help="Description">
        <div className="flex">
          <Text>
            <FormattedMessage id="hint" />
          </Text>
          <div>
            <div className="flex">
              <Input aria-describedby="existing-description" />
            </div>
          </div>
        </div>
      </FormField>,
    );
    const input = document.querySelector("input")!;
    expect(document.querySelector("label[for]")!.getAttribute("for")).toBe(input.id);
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
    expect(document.querySelector("label[for]")!.getAttribute("for")).toBe("language");
  });
});
