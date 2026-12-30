// Microsoft's own checker (Open XML SDK, MIT) on every Office file of a folder. Ends with 1 when one of them has a fault.
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Validation;

// openpyxl writes the marks of a font in another order than the rule. Excel has taken its files so for years.
static bool IsKnown(ValidationErrorInfo one) => one.Part?.Uri.ToString() == "/xl/styles.xml" && one.Path?.XPath.Contains("/x:font[") == true && one.Id == "Sch_UnexpectedElementContentExpectingComplex";

var validator = new OpenXmlValidator(FileFormatVersions.Microsoft365);
int files = 0, wrong = 0;
foreach (var file in Directory.EnumerateFiles(args[0], "*", SearchOption.AllDirectories).Order())
{
    List<string> found;
    try
    {
        using OpenXmlPackage? package = Path.GetExtension(file) switch
        {
            ".xlsx" => SpreadsheetDocument.Open(file, false),
            ".pptx" => PresentationDocument.Open(file, false),
            ".docx" => WordprocessingDocument.Open(file, false),
            _ => null,
        };
        if (package is null) continue;
        found = validator.Validate(package).Where(one => !IsKnown(one)).Select(one => $"{one.Id} {one.Part?.Uri} {one.Path?.XPath}\n      {one.Description}").Distinct().ToList();
    }
    catch (Exception error) when (error is OpenXmlPackageException or InvalidDataException or System.Xml.XmlException or FileFormatException)
    {
        found = [$"does not open: {error.Message}"];
    }
    files++;
    if (found.Count > 0) wrong++;
    Console.WriteLine($"{(found.Count > 0 ? "WRONG" : "ok   ")} {Path.GetRelativePath(args[0], file)}");
    foreach (var one in found) Console.WriteLine($"   {one}");
}
Console.WriteLine($"{files} files, {wrong} with a fault");
return wrong > 0 || files == 0 ? 1 : 0;
