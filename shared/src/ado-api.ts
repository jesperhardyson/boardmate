// Azure DevOps Server 2022 supports REST api-version up to 7.0. NEVER use
// 7.1 (it only exists in Azure DevOps Services). 7.0 works in both.
// The preview versions are per minor release: Extension Data/ExtensionManagement
// is 7.0-preview.1 and work item comments are 7.0-preview.3 (7.1 had
// preview.4). The Search API (workitemsearchresults) exists in 7.0 and uses
// the regular version.
export const ADO_API_VERSION = "7.0";
export const ADO_API_VERSION_EXTENSION_DATA = "7.0-preview.1";
export const ADO_API_VERSION_COMMENTS = "7.0-preview.3";
