// WireViz 0.4.1 builds connector and cable labels as Graphviz HTML tables.
// Style titles and format accessory rows before Graphviz measures the labels.
export const WIREVIZ_DIAGRAM_TYPOGRAPHY = String.raw`
import re
from html import escape as wireform_escape_html
import wireviz.Harness as wireform_harness_module

wireform_nested_table = wireform_harness_module.nested_html_table
wireform_additional_rows = wireform_harness_module.get_additional_component_table
wireform_report_accessory_items = {}
wireform_mini_bom_entry = re.compile(
    r'(<td align="left" balign="left">)(\S+)(?: (.*?))? x #([1-9][0-9]*) \((.*?)\)(</td>)',
    re.DOTALL,
)

def wireform_bold_designator_table(rows, table_attrs=""):
    # WireViz reserves the first row for the designator, even when hidden.
    designator = rows[0][0] if rows else None
    if designator:
        # A leading <tdX...> supplies attributes to the enclosing table cell.
        attributes, separator, label = "", "", designator
        if designator.startswith("<tdX"):
            attributes, separator, label = designator.partition(">")
        rows = [[f"{attributes}{separator}<b>{label}</b>"], *rows[1:]]
    return wireform_nested_table(rows, table_attrs)

def wireform_format_additional_components(harness, component):
    rows = wireform_additional_rows(harness, component)
    if not rows:
        return rows
    rows[0] = [f"<b>{rows[0][0]}</b>"]
    if not harness.options.mini_bom_mode:
        return rows

    report_items = wireform_report_accessory_items.get(component.name)
    if report_items is not None:
        # WireViz skips entries whose quantity multiplier evaluates to zero.
        report_items = [
            item for part, item in zip(component.additional_components, report_items)
            if component.get_qty_multiplier(part.qty_multiplier)
        ]
    for index, row in enumerate(rows[1:]):
        def reformat(match):
            opening, quantity, explicit_unit, wireviz_item, part_type, closing = match.groups()
            if report_items is None:
                item_number = int(wireviz_item)
                # The vendored WireViz BOM assigns contiguous, one-based row IDs.
                bom_unit = harness.bom()[item_number - 1].get("unit")
            else:
                item = report_items[index] if index < len(report_items) else None
                item_number = item["itemNumber"] if item else None
                bom_unit = item["unit"] if item else None
            escaped_unit = wireform_escape_html(bom_unit, quote=False) if bom_unit else ""
            label = wireform_format_accessory(part_type, quantity, explicit_unit, item_number, escaped_unit)
            return opening + label + closing

        rows[index + 1] = wireform_mini_bom_entry.sub(reformat, row, count=1)
    return rows

wireform_harness_module.nested_html_table = wireform_bold_designator_table
wireform_harness_module.get_additional_component_table = wireform_format_additional_components
`;
