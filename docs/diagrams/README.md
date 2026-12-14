# System diagrams

The editable Mermaid files and rendered SVGs describe the implemented flows.

| Diagram | Mermaid source | Preview |
| --- | --- | --- |
| Component boundaries | [Source](components.mmd) | [SVG](rendered/components.svg) |
| Data model and constraints | [Source](data-model.mmd) | [SVG](rendered/data-model.svg) |
| Server lifecycle | [Source](server-state.mmd) | [SVG](rendered/server-state.svg) |
| IP lifecycle | [Source](ip-state.mmd) | [SVG](rendered/ip-state.svg) |
| Create with ambiguous provider response | [Source](create-server.mmd) | [SVG](rendered/create-server.svg) |
| Concurrent billing and recovery | [Source](billing-run.mmd) | [SVG](rendered/billing-run.svg) |
| Concurrent IP transfer | [Source](move-ip.mmd) | [SVG](rendered/move-ip.svg) |
| Out-of-order search responses | [Source](search.mmd) | [SVG](rendered/search.svg) |

Render any source with Mermaid CLI. For example, from the repository root:

```sh
npx --yes --package=@mermaid-js/mermaid-cli@12.2.0 mmdc -i docs/diagrams/components.mmd -o docs/diagrams/rendered/components.svg --no-font-embed
```
