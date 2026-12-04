// WireViz 0.4.1 builds connector and cable labels as Graphviz HTML tables.
// Style the actual title and section rows before Graphviz measures the labels.
export const WIREVIZ_DIAGRAM_TYPOGRAPHY = `
import wireviz.Harness as wireform_harness_module

wireform_nested_table = wireform_harness_module.nested_html_table
wireform_additional_rows = wireform_harness_module.get_additional_component_table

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

def wireform_bold_additional_components(harness, component):
    rows = wireform_additional_rows(harness, component)
    if rows:
        rows[0] = [f"<b>{rows[0][0]}</b>"]
    return rows

wireform_harness_module.nested_html_table = wireform_bold_designator_table
wireform_harness_module.get_additional_component_table = wireform_bold_additional_components
`;
