-- Keep file names out of the system shell, including those in untrusted notes.
local dirs = {}
function os.exists(path)
  if pandoc.system.copy then
    local dir = pandoc.path.directory(path)
    if not dirs[dir] then
      local ok, names = pcall(pandoc.system.list_directory, dir)
      dirs[dir] = {}
      if ok then
        for _, name in ipairs(names) do dirs[dir][name] = true end
      end
    end
    return dirs[dir][pandoc.path.filename(path)] or false
  end
  local file = io.open(path, 'rb')
  if not file then return false end
  file:close()
  return true
end

function os.copy(src, dest)
  if pandoc.system.copy then
    pandoc.system.copy(src, dest)
    dirs[pandoc.path.directory(dest)] = nil
    return
  end
  local input = assert(io.open(src, 'rb'))
  local output = assert(io.open(dest, 'wb'))
  for chunk in input:lines(65536) do assert(output:write(chunk)) end
  assert(input:close())
  assert(output:close())
end

function os.mkdir(dir)
  pandoc.system.make_directory(dir, true)
end

function string.starts_with(str, start)
  return str:sub(1, #start) == start
end

function string.ends_with(str, ending)
  return ending == '' or str:sub(-#ending) == ending
end
