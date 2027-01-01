"""Registry of server-side tools. Add a module, then list its `ServerTool` here."""
from .base import ServerTool, ToolUserError
from .compress import tool as compress_tool
from .handout import tool as handout_tool
from .images import tool as images_tool
from .ocr import tool as ocr_tool
from .office import tool as office_tool
from .pages import extract_tool, merge_tool, organize_tool, remove_tool
from .pdf_more import compare_tool, html_tool, pdfa_tool, pptx_tool, redact_tool
from .pdf_extra import pdf_to_excel_tool, pdf_to_jpg_tool, repair_tool
from .pdf_to_md import tool as pdf_to_md_tool
from .pdf_to_word import tool as pdf_to_word_tool
from .security import protect_tool, unlock_tool

TOOLS: dict[str, ServerTool] = {
    t.slug: t for t in (compress_tool, office_tool, protect_tool, unlock_tool, ocr_tool, pdf_to_word_tool, pdf_to_md_tool,
              pdf_to_jpg_tool, pdf_to_excel_tool, repair_tool,
              redact_tool, compare_tool, pptx_tool, pdfa_tool, html_tool, merge_tool, remove_tool, extract_tool, organize_tool,
              images_tool, handout_tool)
}

__all__ = ["TOOLS", "ServerTool", "ToolUserError"]
