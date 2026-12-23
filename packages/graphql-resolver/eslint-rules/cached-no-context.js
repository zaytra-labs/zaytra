/** A cacheable body does not read implicit context fields that are absent from scope/vary. */
export const cachedNoContext = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      context:
        "Pass parameters to @Cached explicitly; tenant and vary are set by the query definition.",
    },
  },
  create(context) {
    const cachedMethods = [];
    return {
      MethodDefinition(node) {
        if (
          node.decorators?.some(
            (d) => (d.expression.callee?.name ?? d.expression.name) === "Cached",
          )
        ) {
          cachedMethods.push(node);
        }
      },
      "MethodDefinition:exit"(node) {
        if (cachedMethods.at(-1) === node) {
          cachedMethods.pop();
        }
      },
      MemberExpression(node) {
        if (!cachedMethods.length) {
          return;
        }
        const name = node.computed ? node.property.value : node.property.name;
        if (["$ctx", "ctx", "context", "request", "headers"].includes(name)) {
          context.report({ node, messageId: "context" });
        }
      },
    };
  },
};
