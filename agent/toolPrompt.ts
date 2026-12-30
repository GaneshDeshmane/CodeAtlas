export const tools = [
  {
      type: "function",
      function: {
          name: "searchCode",
          description:
              "Search the repository for relevant code. " +
              "Each result has a 'path'. Use that exact path with readFile and editFile.",
          parameters: {
              type: "object",
              properties: {
                  query: {
                      type: "string",
                      description: "What to search for, such as 'user route' or 'login validation'"
                  }
              },
              required: ["query"]
          }
      }
  },
  {
      type: "function",
      function: {
          name: "readFile",
          description:
              "Read a file from the repository. " +
              "filePath must exactly match a path returned by searchCode.",
          parameters: {
              type: "object",
              properties: {
                  filePath: { type: "string", description: "Path of the file to read" }
              },
              required: ["filePath"]
          }
      }
  },
  {
      type: "function",
      function: {
          name: "editFile",
          description:
              "Replace one exact piece of text in a file. " +
              "filePath must exactly match a path returned by searchCode.",
          parameters: {
              type: "object",
              properties: {
                  filePath: { type: "string", description: "Path of the file to edit" },
                  oldCode: { type: "string", description: "Exact text from the file, appearing only once" },
                  newCode: { type: "string", description: "Text that replaces oldCode" }
              },
              required: ["filePath", "oldCode", "newCode"]
          }
      }
  }
];